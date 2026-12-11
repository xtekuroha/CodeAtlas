<p align="center">
    <img src="docs/assets/logo.svg" width="88" alt="CodeAtlas logo">
</p>

<h1 align="center">CodeAtlas</h1>

<p align="center"><em>An interactive architecture map of a source repository, with each dependency linked to its declaration.</em></p>

<p align="center"><a href="README.ru.md">Русский</a></p>

<p align="center">
    <a href="#overview">Overview</a> ·
    <a href="#using-the-map">Map</a> ·
    <a href="#getting-started">Run locally</a> ·
    <a href="#language-support">Languages</a> ·
    <a href="#performance">Benchmarks</a>
</p>

<p align="center">
    <img src="https://img.shields.io/badge/React-19.3.1-28667A?style=flat-square" alt="React 19.3.1">
    <img src="https://img.shields.io/badge/TypeScript-5.9.3-356993?style=flat-square" alt="TypeScript 5.9.3">
    <img src="https://img.shields.io/badge/ELK.js-0.11.0-426852?style=flat-square" alt="ELK.js 0.11.0">
    <img src="https://img.shields.io/badge/License-MIT-575F65?style=flat-square" alt="License MIT">
</p>

## Overview

Start with a directory map, choose an interesting module and follow an arrow to the exact import or include statement. For example, a C# `using Services;` can refer to a namespace spread across several files. The map keeps that namespace together and the inspector lists its member files.

The project library accepts a public GitHub repository, a local folder or a ZIP. The bundled **Inside CodeAtlas** example analyzes a snapshot of this application's source. **Small example** opens the smaller `relay-console` fixture through the same analysis pipeline.

## Screenshots and demo

<p align="center">
    <img src="docs/assets/showcase.png" width="100%" alt="CodeAtlas workspace from the running application">
</p>

<p align="center">
    <img src="docs/assets/demo.gif" width="760" alt="Navigating the project and opening source evidence">
</p>

| Workspace                                                      | Detail                                                              |
| -------------------------------------------------------------- | ------------------------------------------------------------------- |
| ![Project library](docs/assets/screenshots/library.png)        | ![Directory architecture](docs/assets/screenshots/architecture.png) |
| ![File dependencies](docs/assets/screenshots/dependencies.png) | ![Selected file neighborhood](docs/assets/screenshots/focus.png)    |
| ![Cyclic components](docs/assets/screenshots/cycles.png)       | ![Source inspector](docs/assets/screenshots/source.png)             |
| ![Dark theme](docs/assets/screenshots/dark.png)                | ![Narrow viewport](docs/assets/screenshots/mobile.png)              |

Desktop screenshots are 1440 × 900. The narrow viewport is 390 × 820. The Cycles view uses a real ZIP snapshot of Requests with 98 files, 578 dependency records, one file cycle group and one skipped file. The other screens show CodeAtlas. [Requests snapshot](https://github.com/psf/requests/tree/76dfda3dbbe33933fa68700320ad889a3b97aa6a) · [Social preview](docs/assets/social-preview.png)

## Getting started

Use Node.js 24 and npm. From the directory containing `package.json`, run the following commands on Windows, macOS or Linux.

```sh
npm ci
npm run dev
```

Open the local address printed by Vite. Choose **Explore CodeAtlas** for a first look. To serve the production bundle locally, run:

```sh
npm run build
npm run preview
```

A static host can serve the entire `dist/` directory, including its workers and WASM assets, over HTTPS. The build uses relative asset URLs for hosting under a subdirectory.

## Using the map

| Question                          | Action                                                                                                                                                                        |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Where should I start?             | In **Architecture**, open a directory card. Use breadcrumbs to return to its parent. Expand a group or filter by language to reduce the number of visible files.              |
| What does this file depend on?    | Find it with **Ctrl/Cmd + K** or select it in the explorer. **Focus** shows its direct neighborhood. The inspector separates incoming and outgoing dependencies.              |
| Why does this arrow exist?        | In **Dependencies**, select a connection, then a source location. The inspector opens the file at the recorded line. A grouped connection can represent several import sites. |
| Can one file reach another?       | Select the starting file, open **Trace path** and choose a destination. The result follows directed internal file links.                                                      |
| Which files form a cycle?         | Open **Cycles**. Inspect a file component or a package/namespace component. A group node lists its member files. A confirmed self-import also forms a file component.         |
| Which imports need a closer look? | In **Insights**, inspect unresolved, ambiguous and dynamic records. Follow a record to its source. Files without incoming links may be application entry points.              |

The arrow points from the source that declares a dependency to its target. Zooming changes the amount of information shown inside nodes. Drag the canvas to pan or choose **Fit map** to reset the camera. The explorer and inspector resize, and narrow layouts can show one panel at a time.

## Import, storage and configuration

| Input           | Behavior                                                                                                                                                                                                                                                                                                                               |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public GitHub   | Paste `owner/repo` or its repository URL. Leave the branch empty for the default or choose **List branches**. The provider pins the snapshot to a commit SHA, walks truncated Git trees and fetches source bodies from the raw-content host with up to six concurrent requests. Rate-limit errors include an alternative local import. |
| Local folder    | Select the project root. Supported source, manifests, documentation and text resources are read in the browser. The folder picker depends on browser support for directory selection.                                                                                                                                                  |
| ZIP             | Choose or drop a ZIP. A worker validates paths and size limits and extracts matching files locally.                                                                                                                                                                                                                                    |
| Recent projects | GitHub snapshots are cached. For a folder or archive, enable **Keep a copy in Recent projects** to retain its sources and analysis on this device. The cache keeps up to six snapshots and keys each by repository or local identity, revision and analyzer version.                                                                   |

There are no required environment variables or server credentials. Theme and panel settings use local browser storage. Clearing site data removes those preferences and the saved projects. Production builds cache the app shell and previously fetched same-origin assets through a service worker. For a disconnected session, first open the production application and load the needed language and map assets while online, or serve the complete build from localhost. Saved snapshots can reopen directly from the library.

| Resource limit                            | Result                                                                                   |
| ----------------------------------------- | ---------------------------------------------------------------------------------------- |
| 512 KiB per file                          | Oversized files are skipped. Binary files and invalid UTF-8 are excluded.                |
| 1,500 files or 16 MiB of selected content | A larger import stops with an error. A smaller folder or ZIP can be imported separately. |
| ZIP size of 48 MiB or 50,000 entries      | Archives exceeding either bound are rejected.                                            |

Generated and dependency directories such as `node_modules`, `.git`, `dist` and `coverage` are excluded. A compilation database under `build/` has a specific inclusion rule. The providers read configuration and code as data. They do not execute imported scripts.

## Technology stack

| Installed dependency                                 | Responsibility                                                                    |
| ---------------------------------------------------- | --------------------------------------------------------------------------------- |
| React 19.3.1, TypeScript 5.9.3                       | Workspace and typed analysis model. The compiler API also parses JS and TS.       |
| web-tree-sitter 0.25.10, tree-sitter-wasms 0.1.13    | Syntax trees from locally hosted grammars loaded when a matching file is present. |
| ELK.js 0.11.0, SVG, HTML                             | Layered layout, routed edges and selectable directory and file nodes.             |
| Vite 7.3.8, Tailwind CSS 4.3.5, Lucide React 0.468.0 | Static build, styles and interface icons.                                         |
| fflate 0.8.4, Web Workers, IndexedDB                 | Local ZIP extraction, analysis away from the UI thread, versioned snapshots.      |
| fast-xml-parser 5.12.1, smol-toml 1.9.1, yaml 2.9.1  | Read supported data fields from build manifests.                                  |
| Vitest 4.1.12, Playwright 1.66.0                     | Core, provider, projection and browser tests.                                     |
| ESLint 10.16.0 | Static checks for JavaScript and TypeScript. |

Exact package versions are recorded in the lockfile. [package-lock.json](package-lock.json)

## Architecture

The provider returns a path-to-source snapshot. A worker recognizes files, extracts dependency sites with the appropriate parser and resolves them against the complete inventory. Each record carries the original expression, its line range, the resolution method and the target category.

```mermaid
flowchart LR
    Source["GitHub / ZIP / folder"] --> Provider["Repository provider"]
    Provider --> Worker["Analysis worker"]
    Worker --> Model["Files and dependency records"]
    Model --> Cache["IndexedDB"]
    Model --> Map["Map projection"]
    Map --> Layout["ELK worker"]
    Layout --> Canvas["SVG / HTML"]
```

A file-to-file link enters the adjacency lists only when its internal target is confirmed. Kosaraju’s algorithm finds strongly connected components using iterative depth-first traversals. A separate component pass tracks cycles between confirmed logical targets of the same kind using their member files. Repeated import sites remain individually inspectable. Folder aggregation groups the displayed edges by their visible endpoints. Breadth-first search traces the shortest directed file path.

```mermaid
sequenceDiagram
    actor User as Reader
    participant Map as Map
    participant Records as Dependency records
    participant Inspector as Inspector
    User->>Map: Select a directed edge
    Map->>Records: Find sites between visible endpoints
    Records-->>Map: Expressions, paths, lines
    User->>Map: Open source line
    Map->>Inspector: Select file and reveal location
```

[Architecture, algorithms and extension points](docs/architecture.md)

## Project structure

```text
CodeAtlas/
├── .github/workflows/check.yml
├── src/
│   ├── providers/           
│   ├── storage/             
│   ├── core/
│   │   ├── adapters/        
│   │   └── ecosystems/      
│   ├── visualization/       
│   ├── workspace/           
│   └── demo/                
├── tests/
├── e2e/
├── scripts/
├── public/
├── docs/
│   ├── architecture.md
│   ├── benchmarks.json
│   └── assets/
│       ├── logo.svg
│       ├── showcase.png
│       ├── social-preview.png
│       ├── demo.gif
│       └── screenshots/
├── package-lock.json
└── vite.config.ts
```

| Module                                       | Responsibility                                                                                |
| -------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `src/providers/`                             | Obtain a source snapshot, cap reads, normalize paths and report progress.                     |
| `src/core/project.ts`                        | Coordinates recognition, parsing, resolution and graph construction.                          |
| `src/core/adapters/`, `src/core/ecosystems/` | Turn syntax into import sites and resolve them within each ecosystem.                         |
| `src/core/graph.ts`                          | Builds file adjacency and extracts strongly connected components.                             |
| `src/storage/cache.ts`                       | Stores compatible source/analysis pairs and the project library.                              |
| `src/visualization/`                         | Selects visible nodes, aggregates relations, lays out the map and links edges back to source. |
| `src/workspace/`                             | Connects the worker, file explorer, inspector, filters and analytics.                         |

## Language support

The level describes the strongest implemented operation for that language. **1** recognizes and displays source. **2** also produces syntax diagnostics. **3** extracts declarations or import sites. **4** resolves documented repository-local targets. **5** additionally reads specific project or build configuration. The final column defines the supported subset. The same registry powers the in-app language support dialog.

| Language / format                                         | Level | Implemented scope                                                                                                                                                                 |
| --------------------------------------------------------- | ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| JavaScript, JSX, TypeScript, TSX                          | 5     | Compiler AST, relative and index files, local `baseUrl` and `paths`, type-only imports, re-exports, literal `require` and dynamic import sites.                                   |
| Python                                                    | 4     | Absolute and relative imports, package initializers and root/`src` layouts. Runtime `sys.path` edits are outside the resolver.                                                    |
| C, C++                                                    | 5     | Quoted and system includes with repository-local include flags from `compile_commands.json`. Macros remain dynamic.                                                               |
| Objective-C                                               | 5     | Literal `#import` and `#include`, using the same include-path rules. SDK headers may be external.                                                                                 |
| C#                                                        | 5     | Declared namespaces, alias/static `using`, types and direct unconditional `.csproj` references. Several files may belong to one namespace.                                        |
| Java, Kotlin                                              | 5     | Qualified imports, Kotlin aliases, wildcard package targets and conventional source sets. Literal Kotlin DSL project references and direct Maven reactor coordinates are checked. |
| Go                                                        | 5     | `go.mod` module names and local package directories. Build constraints and `replace` directives are outside this model.                                                           |
| Rust                                                      | 5     | Declared `mod` trees, `crate`/`self`/`super`, literal `#[path]`, Cargo library roots and local path dependencies, including inherited workspace entries.                          |
| PHP                                                       | 5     | Qualified class declarations, Composer PSR-4 mappings and literal includes anchored to `__DIR__`. Bare includes depend on process settings.                                       |
| Dart                                                      | 5     | Relative import, export and part URIs. `pubspec.yaml` resolves the current package and local path dependencies. Conditional alternatives retain separate candidates.              |
| Ruby                                                      | 4     | Literal `require_relative` maps to a Ruby file. Bare `require` depends on the runtime load path or installed gems.                                                                |
| Zig                                                       | 4     | Relative `@import` files and the `std` and `builtin` modules. Named build modules need build-system context.                                                                      |
| Shell / Bash                                              | 4     | `source` and `.` statements, with file resolution for the explicit script-directory pattern using `BASH_SOURCE[0]`. Working-directory paths remain open.                          |
| HTML, CSS                                                 | 4     | Relative script and stylesheet URLs, a literal HTML base, and literal CSS `@import`. A deployment or bundler may rewrite URLs.                                                    |
| Vue                                                       | 5     | JS/TS in script blocks, tsconfig paths and external script/style sources. Template expressions are outside the dependency graph.                                                  |
| Swift                                                     | 3     | Import paths and named declarations. SwiftPM target membership requires additional build information.                                                                             |
| Scala                                                     | 3     | Import paths and declarations, with unresolved selectors and build classpaths.                                                                                                    |
| Elixir                                                    | 3     | Literal `alias`, `use`, `import` and `require`. Mix and macro expansion require runtime context.                                                                                  |
| Lua                                                       | 2     | Syntax tree and diagnostics. The bundled grammar can flag valid Lua expressions.                                                                                                  |
| JSON, YAML, TOML                                          | 2     | Syntax diagnostics. Selected configuration files also supply data to the language-specific resolvers.                                                                             |
| Haskell, Clojure, R, PowerShell, SCSS/Sass, Svelte, SQL   | 1     | File recognition, tree entry and source viewer.                                                                                                                                   |
| Markdown, XML / SVG, configuration, other registered text | 1     | Read-only source, including manifests, documentation and text assets. File names and extensions determine recognition.                                                            |

[Language registry](src/core/languages.ts)

## Extending the analyzer

1. Describe the language ID, extensions or exact filenames, grammar and support level in the registry. The library's support dialog reads that registry.
2. Write an adapter implementing `LanguageAdapter` in `src/core/plugin.ts`. Extract literal dependency sites and their source ranges from the syntax tree. Return declarations and exports only when the grammar supports them.
3. Add a resolver only for provable targets. Keep package and namespace targets as entities with member files. Return candidates for ambiguous imports and preserve the original expression for dynamic ones.
4. Register the adapter and the locally served grammar asset. For an isolated integration, pass `languages`, `adapters` and `grammarAssets` through the options of `analyzeProject`. A bundled language also needs to be visible to the default provider registry.
5. Add a small project with expected targets, line ranges, missing files and counterexamples. Update the support matrix in both READMEs and change the analyzer version when cached results would differ. [Adapter interface](src/core/plugin.ts) · [Analysis entry point](src/core/project.ts)

## Testing and code quality

From the repository root, run the static checks, unit tests and production build. Playwright opens the preview build on localhost.

```sh
npm run lint
npm test
npm run build
npx playwright install chromium
npm run test:browser
```

Vitest checks parser output, resolution, ambiguity, source ranges, cycles and map projections. Provider tests cover branch selection, truncated trees, cancellation, archive limits and cached identities. The browser suite exercises the workflow through the rendered application. CI commands are defined in the repository. [GitHub Actions](.github/workflows/check.yml)

| Verified on the production revision | Result                                                                                                                                            |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vitest                              | 73 passed across five test files.                                                                                                                 |
| Playwright                          | Five browser tests passed, including directed path and source-line navigation, folder import, offline reload, cancellation and a narrow viewport. |
| Live GitHub import                  | `xtekuroha/HungryPeople` opened with 95 recognized files and 742 dependency records. Reopening its cached snapshot succeeded.                     |

The browser tests include an interrupted parser run and an offline session that reopens a saved snapshot and analyzes another local project. [Browser scenarios](e2e/workspace.spec.ts)

## Performance

The production build was served on localhost on Windows x64, with an AMD Ryzen 7 9700X (16 logical processors), 31.1 GiB RAM and Node.js 24.22.1. Edge 158.0.4370.61 ran at 1440 × 900. Each repository ZIP was downloaded once at a pinned commit. Each phase below is the median of three fresh browser contexts per archive, with service workers disabled. Times are milliseconds.

| Repository / commit                                                                                                         | Files | Records | ZIP import | Parse | Resolve | Graph | Layout |
| --------------------------------------------------------------------------------------------------------------------------- | ----- | ------- | ---------- | ----- | ------- | ----- | ------ |
| [pallets/itsdangerous @ 672971d](https://github.com/pallets/itsdangerous/tree/672971d66a2ef9f85151e53283113f33d642dabd)     | 48    | 120     | 25.2       | 69.6  | 1.4     | 0.5   | 150.3  |
| [go-chi/chi @ 7a71d40](https://github.com/go-chi/chi/tree/7a71d40988a63728d8a700c0667325ed29fd3933)                         | 111   | 399     | 22.8       | 135.9 | 1.3     | 0.6   | 142.2  |
| [benhoyt/inih @ 7947172](https://github.com/benhoyt/inih/tree/79471727c425cd8007d6e45133bf7d60b168f020)                     | 59    | 60      | 22.2       | 146.5 | 0.8     | 1.4   | 151.6  |
| [xtekuroha/HungryPeople @ ee3479b](https://github.com/xtekuroha/HungryPeople/tree/ee3479bf4eef410a42b7221317d22d405619018f) | 95    | 742     | 41         | 119.9 | 7       | 1.2   | 117.2  |

ZIP import measures the browser’s local read and extraction. Network download durations, visible node counts and individual samples are recorded in the raw results. Layout applies to the visible architecture projection. Heap memory was not measured. To reproduce, build the application, install the Playwright browser and run `npm run benchmark`. [Raw measurements](docs/benchmarks.json) · [Benchmark script](scripts/benchmark.mjs)

## Known limitations

- Source files are inspected at file, module and package level. The graph does not include runtime calls, generated files absent from the snapshot or dependencies injected by a host.
- A literal reference can still depend on build conditions, a deployment root, a search path or a package outside the snapshot. The resolver records the available evidence. A syntax diagnostic can also reflect a grammar version mismatch.
- File cycles and shortest paths use confirmed internal file-to-file links, including explicit type links. Package relations remain available in dependency details. A type cycle alone does not establish a runtime initialization problem.
- Dynamic Gradle configuration, MSBuild conditions, arbitrary compiler flags, Rust macro expansion, Ruby load paths and JavaScript bundler plugins need fuller build models. For details by ecosystem, see the language table.
- GitHub import depends on the public API and network access. Local analysis requires an available app build and its required parser assets.

## Roadmap

Possible next steps are compiler-verified fixtures for additional build configurations, resolver coverage for languages currently at viewer or syntax level, and repeatable browser measurements on larger project snapshots. Changes to a support level should include a reproducible fixture.

## Contributing

Report an analysis discrepancy with a minimal source tree, the dependency you expected, the recorded target and its source location. For map changes, include a screenshot of the affected view. Follow the repository's four-space indentation, explicit blocks, semicolons and typed public interfaces. Run the quality checks before proposing a change. Update the two README files and the architecture notes together when behavior changes.

## License

CodeAtlas source is distributed under the [MIT License](LICENSE). Third-party libraries, bundled grammars and imported repositories retain their own licenses.
