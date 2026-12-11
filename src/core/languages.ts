export interface LanguageInfo {
    id: string;
    name: string;
    level: 1 | 2 | 3 | 4 | 5;
    detail: string;
    extensions: string[];
    names?: string[];
    grammar?: string;
}

export const supportLevels = [
    '',
    'Source viewer',
    'Syntax tree and diagnostics',
    'Declarations and import sites',
    'Repository dependency resolution',
    'Configuration-aware resolution',
] as const;

const javascript = 'Compiler AST, relative modules, literal expressions and local tsconfig paths.';
const viewer = 'File recognition and source inspection.';

export const languages: LanguageInfo[] = [
    { id: 'JS', name: 'JavaScript', level: 5, detail: javascript, extensions: ['js', 'mjs', 'cjs'] },
    { id: 'JSX', name: 'JSX', level: 5, detail: javascript, extensions: ['jsx'] },
    { id: 'TS', name: 'TypeScript', level: 5, detail: javascript, extensions: ['ts', 'mts', 'cts'] },
    { id: 'TSX', name: 'TSX', level: 5, detail: javascript, extensions: ['tsx'] },
    {
        id: 'Python',
        name: 'Python',
        level: 4,
        detail: 'Absolute and relative imports, package initializers and root/src layouts.',
        extensions: ['py', 'pyi', 'pyw'],
        grammar: 'python',
    },
    {
        id: 'C',
        name: 'C',
        level: 5,
        detail: 'Quoted and system includes; repository-local -I, -iquote and -isystem flags in compile_commands.json.',
        extensions: ['c', 'h'],
        grammar: 'c',
    },
    {
        id: 'C++',
        name: 'C++',
        level: 5,
        detail: 'C/C++ include resolution and compilation databases; no macro expansion.',
        extensions: ['cpp', 'cxx', 'cc', 'hpp', 'hxx', 'hh', 'ipp', 'tpp', 'inl'],
        grammar: 'cpp',
    },
    {
        id: 'Go',
        name: 'Go',
        level: 5,
        detail: 'go.mod module paths and local packages; build tags and replace directives are not evaluated.',
        extensions: ['go'],
        grammar: 'go',
    },
    {
        id: 'Rust',
        name: 'Rust',
        level: 5,
        detail: 'Cargo crate roots, module declarations and explicit module paths.',
        extensions: ['rs'],
        grammar: 'rust',
    },
    {
        id: 'PHP',
        name: 'PHP',
        level: 5,
        detail: 'Namespaces, literal includes and Composer PSR-4 autoload mappings.',
        extensions: ['php', 'phtml'],
        grammar: 'php',
    },
    {
        id: 'Java',
        name: 'Java',
        level: 5,
        detail: 'Package/type imports with conventional Maven and Gradle source roots.',
        extensions: ['java'],
        grammar: 'java',
    },
    {
        id: 'Kotlin',
        name: 'Kotlin',
        level: 5,
        detail: 'Package/type imports with conventional Maven and Gradle source roots.',
        extensions: ['kt', 'kts'],
        grammar: 'kotlin',
    },
    {
        id: 'C#',
        name: 'C#',
        level: 5,
        detail: 'Namespaces, using directives and project references.',
        extensions: ['cs'],
        grammar: 'c_sharp',
    },
    {
        id: 'Dart',
        name: 'Dart',
        level: 5,
        detail: 'Relative and package URIs, exports, parts and pubspec package names.',
        extensions: ['dart'],
        grammar: 'dart',
    },
    {
        id: 'Ruby',
        name: 'Ruby',
        level: 4,
        detail: 'Literal require_relative targets. Bare requires depend on the Ruby load path.',
        extensions: ['rb', 'rake', 'gemspec'],
        names: ['Rakefile', 'Gemfile'],
        grammar: 'ruby',
    },
    {
        id: 'Swift',
        name: 'Swift',
        level: 3,
        detail: 'Import paths and named declarations; SwiftPM module membership is not inferred.',
        extensions: ['swift'],
        grammar: 'swift',
    },
    {
        id: 'Lua',
        name: 'Lua',
        level: 2,
        detail: 'Grammar diagnostics only; some valid expressions may be flagged by the bundled grammar.',
        extensions: ['lua'],
        grammar: 'lua',
    },
    {
        id: 'Scala',
        name: 'Scala',
        level: 3,
        detail: 'Import paths and declarations; selectors and build classpaths are not resolved.',
        extensions: ['scala', 'sc', 'sbt'],
        grammar: 'scala',
    },
    {
        id: 'Objective-C',
        name: 'Objective-C',
        level: 5,
        detail: 'Preprocessor #import and #include with repository-local compilation database paths.',
        extensions: ['m', 'mm'],
        grammar: 'objc',
    },
    {
        id: 'Zig',
        name: 'Zig',
        level: 4,
        detail: 'Relative @import files and standard/builtin modules.',
        extensions: ['zig'],
        grammar: 'zig',
    },
    {
        id: 'Elixir',
        name: 'Elixir',
        level: 3,
        detail: 'Literal alias, import, use and require declarations; macros and Mix are not expanded.',
        extensions: ['ex', 'exs'],
        grammar: 'elixir',
    },
    { id: 'Haskell', name: 'Haskell', level: 1, detail: viewer, extensions: ['hs', 'lhs'] },
    {
        id: 'Clojure',
        name: 'Clojure',
        level: 1,
        detail: viewer,
        extensions: ['clj', 'cljs', 'cljc', 'edn'],
    },
    { id: 'R', name: 'R', level: 1, detail: viewer, extensions: ['r', 'rmd'] },
    {
        id: 'Shell',
        name: 'Shell / Bash',
        level: 4,
        detail: 'Source directives anchored to the script directory; working-directory paths remain unresolved.',
        extensions: ['sh', 'bash'],
        names: ['.bashrc', '.bash_profile'],
        grammar: 'bash',
    },
    {
        id: 'PowerShell',
        name: 'PowerShell',
        level: 1,
        detail: viewer,
        extensions: ['ps1', 'psm1', 'psd1'],
    },
    {
        id: 'HTML',
        name: 'HTML',
        level: 4,
        detail: 'Relative script and stylesheet URLs with a literal document base.',
        extensions: ['html', 'htm'],
        grammar: 'html',
    },
    {
        id: 'CSS',
        name: 'CSS',
        level: 4,
        detail: 'Literal @import strings and URL references to stylesheets.',
        extensions: ['css'],
        grammar: 'css',
    },
    { id: 'SCSS', name: 'SCSS', level: 1, detail: viewer, extensions: ['scss', 'sass'] },
    {
        id: 'Vue',
        name: 'Vue',
        level: 5,
        detail: 'Embedded JS/TS and tsconfig paths, external script/style sources; template expressions are not resolved.',
        extensions: ['vue'],
        grammar: 'vue',
    },
    { id: 'Svelte', name: 'Svelte', level: 1, detail: viewer, extensions: ['svelte'] },
    { id: 'SQL', name: 'SQL', level: 1, detail: viewer, extensions: ['sql'] },
    {
        id: 'JSON',
        name: 'JSON',
        level: 2,
        detail: 'JSON document syntax diagnostics.',
        extensions: ['json'],
    },
    {
        id: 'YAML',
        name: 'YAML',
        level: 2,
        detail: 'YAML document syntax diagnostics without evaluating tags or expanding aliases.',
        extensions: ['yml', 'yaml'],
    },
    {
        id: 'TOML',
        name: 'TOML',
        level: 2,
        detail: 'TOML document syntax diagnostics.',
        extensions: ['toml'],
    },
    {
        id: 'Markdown',
        name: 'Markdown',
        level: 1,
        detail: viewer,
        extensions: ['md', 'mdx', 'markdown'],
    },
    {
        id: 'XML',
        name: 'XML / SVG',
        level: 1,
        detail: viewer,
        extensions: ['xml', 'svg', 'csproj', 'slnx', 'props', 'targets', 'plist', 'xaml'],
    },
    {
        id: 'Config',
        name: 'Configuration',
        level: 1,
        detail: viewer,
        extensions: [
            'ini',
            'cfg',
            'conf',
            'properties',
            'gradle',
            'mod',
            'sum',
            'env',
            'jsonc',
            'cmake',
            'sln',
            'lock',
            'work',
            'cabal',
        ],
        names: [
            'Dockerfile',
            'Makefile',
            'CMakeLists.txt',
            '.gitignore',
            '.gitattributes',
            '.editorconfig',
            '.env.example',
            'go.work.sum',
        ],
    },
    {
        id: 'Text',
        name: 'Text / documentation',
        level: 1,
        detail: viewer,
        extensions: ['txt', 'rst', 'adoc', 'csv', 'tsv', 'log', 'graphql', 'proto', 'diff', 'patch'],
        names: ['LICENSE', 'COPYING', 'NOTICE', 'README', 'CHANGELOG', 'AUTHORS'],
    },
];

export function languageForPath(
    path: string,
    registry: readonly LanguageInfo[] = languages,
): string | undefined {
    const name = path.split('/').pop() ?? path;
    const named = registry.find((language) => language.names?.includes(name));

    if (named) {
        return named.id;
    }

    if (/^(?:ts|js)config(?:\.[^/]+)?\.json$/i.test(name)) {
        return 'Config';
    }

    const separator = name.lastIndexOf('.');

    if (separator < 0) {
        return undefined;
    }

    const extension = name.slice(separator + 1).toLowerCase();

    return registry.find((language) => language.extensions.includes(extension))?.id;
}
