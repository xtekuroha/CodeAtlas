# CodeAtlas architecture

CodeAtlas works on a snapshot. All parsers see the same set of repository-relative paths and source strings. The source of those strings can be GitHub, a directory selected on the device, a ZIP, a bundled example or a saved browser entry. Analysis produces plain data. React and ELK consume that data after parsing and resolution have finished.

## From source to a map

```mermaid
flowchart TD
    Git["GitHub branch → commit SHA"] --> Provider["Repository providers"]
    Local["Local files / ZIP"] --> Provider
    Demo["Bundled sources"] --> Worker
    Provider --> Worker["Analysis worker"]
    Worker --> Detect["Recognize languages"]
    Detect --> Compiler["TypeScript Compiler API"]
    Detect --> Grammar["Lazy Tree-sitter grammar"]
    Detect --> Other["Data parser or source viewer"]
    Compiler --> Index["Per-file extraction index"]
    Grammar --> Index
    Other --> Index
    Index --> Resolve["Resolve dependency sites"]
    Resolve --> Model["Files, records, adjacency, SCCs"]
    Model --> Projection["Workspace projection"]
    Model --> Saved["IndexedDB snapshot"]
    Saved --> Projection
    Projection --> Layout["ELK layered layout"]
    Layout --> Canvas["SVG canvas and evidence inspector"]
```

### Import and identity

`loadGitHub` resolves the selected branch to a commit and tree SHA before it fetches source bodies. A cache hit at that commit can reuse the analysis even if another branch points to it. The displayed branch follows the current request. A truncated recursive tree triggers traversal of the immutable child trees. The network provider bounds the number of concurrent source requests and aborts active reads when the import is cancelled. [GitHub provider](../src/providers/github.ts)

Folder and ZIP providers use the same recognition and exclusion policy. File names are repository-relative. The folder picker supplies selected `File` objects. ZIP processing runs in a dedicated worker and validates paths and size limits before inflating selected entries. Local identities use content fingerprints. A local import stays in memory unless the caller elects to remember it. [Providers](../src/providers) · [Storage](../src/storage/cache.ts)

The project library stores a catalogue of recent snapshots alongside their source and analysis records in IndexedDB. A write updates both stores in one transaction. When the snapshot limit is exceeded, the oldest saved entry is evicted. The analysis version is part of the key and catalogue filter. Browsers can deny persistent storage or clear it later. The current workspace remains usable in memory.

### Worker lifecycle

`useProject` starts an import with its own `AbortController`. Opening another project or cancelling an import aborts the active operation. The workspace sends a complete source map to the analysis worker. Progress counts correspond to actual structures, source files, parsing and resolution work. A recent snapshot already contains its analysis and can bypass the worker. [Workspace import lifecycle](../src/workspace/useProject.ts)

```mermaid
sequenceDiagram
    actor Reader
    participant UI as Workspace
    participant Git as GitHub
    participant DB as IndexedDB
    participant Core as Analysis worker
    Reader->>UI: Open URL and branch
    UI->>Git: Resolve branch and immutable commit
    UI->>DB: Look up repository, SHA, analyzer version
    alt Compatible snapshot exists
        DB-->>UI: Sources and analysis
    else Cache miss
        UI->>Git: Load tree and selected file bodies
        UI->>Core: Analyze path-to-source map
        Core-->>UI: Progress and final graph model
        UI->>DB: Save snapshot and catalogue entry
    end
    UI-->>Reader: Open the architecture view
```

## Analysis model

| Type         | Meaning                                                                                                                      |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `SourceMap`  | Repository-relative path to decoded source text.                                                                             |
| `FileNode`   | Path, language, physical lines, exported names and any parser diagnostics or available declarations.                         |
| `ModuleSite` | Specifier, original expression, 1-based inclusive line range, syntax form, runtime/type kind and optional adapter evidence.  |
| `Extraction` | File's import sites, declarations and exports before any cross-file resolution.                                              |
| `Resolution` | Target identifier and target kind, resolution status, explanation, optional candidate paths or entity members.               |
| `Dependency` | A resolved or outstanding site in context, with the originating file and source location.                                    |
| `Analysis`   | File inventory, dependency records, file adjacency in both directions, cyclic components, line totals and per-phase timings. |

The distinction between candidates and members matters. An ambiguous reference has several possible meanings, such as a conditional Dart import with alternative URIs. A C# namespace shared by three files can be an exact namespace target with three known members. Listing the three files as independent file imports would misrepresent that statement. [Model types](../src/core/types.ts) · [Adapter contracts](../src/core/plugin.ts)

### Status and direction

| Status       | Example                                                                                               | Effect on topology                                                                                                                  |
| ------------ | ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `internal`   | A relative TS import resolving to an existing file, or a Go import referring to a repository package. | A confirmed file creates a directed file edge. A package, namespace or project retains its logical identity and member definitions. |
| `external`   | A Dart SDK URI, a package outside this source tree or an external stylesheet URL.                     | The target can appear when external dependencies are shown.                                                                         |
| `ambiguous`  | Equally valid declaration paths, or environment-dependent conditional URIs.                           | Candidate information remains on the original site for inspection.                                                                  |
| `unresolved` | Missing local file or unsupported build rule.                                                         | The site remains in diagnostics and source details.                                                                                 |
| `dynamic`    | An import or include requiring runtime values, a macro or conditional compilation.                    | The original expression remains available for review.                                                                               |

Every arrow goes from the declaring file toward its dependency. `kind` tracks runtime versus explicit type-only syntax; `form` identifies constructs such as `import`, `reexport`, `require`, `use`, `mod` and `include`. These attributes describe different aspects of the same record.

## Parsing and resolution

`analyzeProject` detects registered languages and processes files in a stable path order. `SourceReader` chooses a custom source parser, a Tree-sitter grammar or plain text inspection. A grammar is loaded on demand, reused for that language during the pass and disposed along with the parsed trees after use. A parser failure attaches diagnostics to that file and lets analysis continue. [Project entry point](../src/core/project.ts) · [Source reader](../src/core/readSource.ts)

The second pass resolves sites against the complete index, including files that appear later in lexicographic order. The resolver context exposes source text, per-file extraction, detected language and a cache scoped to the current analysis. A resolver can index declarations once, read manifests as data and search only the files visible within a known package or project. Import statements, package scripts, compiler commands and build scripts remain unexecuted.

### Examples of resolution rules

- **JS and TS.** Relative specifiers, extension substitution, directory index files, local config inheritance, `paths` and `baseUrl` can lead to exact source paths. An unknown computed specifier retains its source expression. The JS/TS adapter uses the TypeScript compiler's syntax tree for literal and type-only constructs.
- **C family and Go.** C-family adapters distinguish quoted headers, system headers and macro forms and can consume supported include flags from a compilation database. Go uses the module path in `go.mod` and a package directory, preserving package membership.
- **JVM and .NET.** A Java import is matched with a qualified declaration in visible source roots. Kotlin package wildcards retain package targets. Direct Maven reactor references require matching literal coordinates. The supported Kotlin DSL subset recognizes literal `include(":module")` and `project(":module")` in conventional layouts. An unconditional .NET `ProjectReference` can expose a namespace in another project.
- **Rust, PHP and Dart.** Rust follows declared module files starting from a crate root and checks local Cargo path dependencies. Composer PSR-4 resolution checks both the mapped path and the declared PHP class. A Dart `package:` URI is matched against the current pubspec or an explicit local package dependency.
- **Other adapters.** Each adapter advertises its own evidence level. For example, Ruby's `require_relative` has a file-relative rule, while ordinary `require` depends on the runtime load path. Vue can delegate its script content to the JS/TS adapter; full template binding falls outside this model. See the [complete language matrix](../README.md#language-support).

### File algorithms

The adjacency lists deduplicate repeated confirmed links between the same two files. The dependency list keeps each site and its source range. Iterative Kosaraju traversals compute strongly connected components over internal file-to-file links in `O(V + E)` traversal time. Components with multiple members and single-file self-loops appear in **Cycles**. Sorting for deterministic presentation is separate from the traversals. Type-only internal file edges participate in this topology.

`groupCycles` builds a separate graph for confirmed logical targets with known members. Each group is keyed by kind, qualified name and member paths so identically named packages from different workspaces can stay distinct. A dependency on another group of the same kind can form a group-to-group edge when the declaring file belongs to the source group. Another application of the SCC algorithm detects cycles between those groups. Self-access within a containing namespace is ignored. [Logical group cycles](../src/core/groupCycles.ts)

**Trace path** uses breadth-first search in outgoing file adjacency and reconstructs a path from predecessor links. **Insights** derives incoming and outgoing counts, language distribution, source lines and unresolved/ambiguous/dynamic records from the same model. A file with zero incoming file edges may be reached through a package target, loaded dynamically or invoked as an entry point. [Graph algorithms](../src/core/graph.ts) · [Trace and map model](../src/visualization/model.ts)

## Projection, layout and interaction

The former force-style point graph was replaced with a hierarchical projection and an ELK layered layout. Directory membership, labels and selectable file previews need predictable space. The projection groups directories, preserves selected and relevant files, and uses drill-down groups for dense views. Multiple source records between the same visible endpoints occupy one routed connection. Its evidence panel can still list each original site.

```mermaid
flowchart LR
    Model["Unfiltered analysis"] --> Filter["Mode, language and scope"]
    Filter --> Nodes["Directories, files and logical targets"]
    Nodes --> Aggregate["Group visible endpoints"]
    Aggregate --> ELK["Hierarchical ELK layout"]
    ELK --> Camera["Pan, zoom and semantic detail"]
    Camera --> Select["Select file, group or connection"]
    Select --> Evidence["Expression and source line"]
```

The projection has explicit visual budgets for nodes and connections. Their values control the current viewport projection, independently of the import limits. **Architecture** prioritizes container-level structure; **Dependencies** emphasizes file-level relations; **Focus** restricts the map to a selected neighborhood; **Cycles** can show file components and separate linked logical entities for package or namespace components. Selecting a group node exposes its member files. Changing zoom can simplify or enrich content within the same node. The layout worker receives dimensions, parent containers and connections. It returns positions, paths and elapsed layout time. [Projection](../src/visualization/projection.ts) · [ELK integration](../src/visualization/elk.ts)

## Extending and testing the core

Inside a Vite application or its test runner, the async public entry point accepts ordinary source strings:

```ts
import { analyzeProject } from './src/core/project';

const project = await analyzeProject({
  'src/main.ts': "import { format } from './format';",
  'src/format.ts': 'export const format = (n: number) => String(n);',
});

const outgoing = project.outgoing['src/main.ts'];
// ['src/format.ts']
```

An adapter can implement `parseSource` for a dedicated parser, `extract` for a Tree-sitter AST, and `resolve` for its own module system. Register the language descriptor and asset along with the adapter. The optional third argument to `analyzeProject` accepts additional language descriptors, adapters and grammar URLs for an integration. The default application importers consult the bundled registry.

A meaningful fixture contains the importing file, its reachable target, an unrelated file with the same basename, and the relevant project manifest. Assert the exact relationship, target kind, status and source lines. Include ambiguous and missing targets. A language listed at syntax level should still be able to display ill-formed files with diagnostics. [Ecosystem fixtures](../tests/ecosystems.test.ts) · [Language tests](../tests/languages.test.ts)

## Reproducing measurements

Build with `npm run build` and run `npm run benchmark` with a Playwright Chromium installation. The script downloads the four pinned GitHub archives once, serves the production build on localhost, and opens each archive in three fresh browser contexts. Median import, parse, resolve, graph and layout times are calculated separately. The output also includes file and record counts, visible node counts, archive sizes, individual runs and environment information. Browser heap or total process memory requires separate instrumentation. [Recorded measurements](benchmarks.json) · [Benchmark script](../scripts/benchmark.mjs)
