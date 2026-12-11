import type { SourceMap } from '../src/core/types';

export const dashboard: SourceMap = {
    'tsconfig.json': '{ "compilerOptions": { "baseUrl": ".", "paths": { "@ui/*": ["src/ui/*"] } } }',
    'src/app.tsx': [
        'import { Button, type Theme } from "@ui/button";',
        'export { next as current } from "./cycle/a.js";',
        'const widget = import("./legacy/widget");',
        'import React from "react";',
        'export const App = () => <Button/>;',
    ].join('\n'),
    'src/ui/button/index.tsx': 'export type Theme = string;\nexport const Button = () => <button/>;',
    'src/cycle/a.ts': 'export { next } from "./b";',
    'src/cycle/b.ts': 'import "./a";\nexport const next = 2;',
    'src/legacy/widget.js': 'module.exports = require("./format.cjs");',
    'src/legacy/format.cjs': 'exports.format = (value) => String(value);',
    'src/empty.jsx': '',
};

export const workspace: SourceMap = {
    'tsconfig.json':
        '{ "files": [], "references": [{"path":"./tsconfig.app.json"},{"path":"./tsconfig.tools.json"}] }',
    'tsconfig.base.json': '{ /* JSONC */ "compilerOptions":{"paths":{"@/*":["./src/*"]}}, }',
    'tsconfig.app.json': '{"extends":"./tsconfig.base","include":["src/**/*"]}',
    'tsconfig.tools.json': '{"include":["tools"],"compilerOptions":{"paths":{"@/*":["./tools/*"]}}}',
    'src/main.ts': 'import "@/helper";',
    'src/helper.ts': '',
    'tools/main.ts': 'import "@/helper";',
    'tools/helper.ts': '',
    'packages/x/tsconfig.json':
        '{"compilerOptions":{"baseUrl":"./lib","paths":{"@/*":["missing/*","*"]}}}',
    'packages/x/start.ts': 'import "@/util"; import "local"; import "@/missing";',
    'packages/x/lib/util.ts': '',
    'packages/x/lib/local/index.ts': '',
};
