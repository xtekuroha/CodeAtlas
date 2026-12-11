import type { Node } from 'web-tree-sitter';

import { directory, joinPath } from '../paths';
import type { Extraction, ModuleSite, ParseContext, ResolveContext } from '../plugin';
import { moduleSite } from '../syntax';
import { childOfType, literal, namedChildren, nearest } from './shared';

export interface GradleExtraction extends Extraction {
    includedProjects?: string[];
}

function argumentsOf(call: Node): Node[] {
    const suffix = childOfType(call, 'call_suffix');
    const argumentsList = suffix && childOfType(suffix, 'value_arguments');

    if (!argumentsList) {
        return [];
    }

    return namedChildren(argumentsList)
        .filter((child) => child.type === 'value_argument')
        .flatMap((argument) => {
            const value = argument.namedChild(0);

            return value ? [value] : [];
        });
}

function projectName(value: Node): string | undefined {
    if (value.type !== 'string_literal') {
        return undefined;
    }

    const name = literal(value.text);

    return name && /^(?::[A-Za-z0-9_.-]+)+$/.test(name) ? name : undefined;
}

export function inspectKotlinBuild(context: ParseContext, result: GradleExtraction): void {
    const script = context.path.split('/').at(-1);

    if (script !== 'settings.gradle.kts' && script !== 'build.gradle.kts') {
        return;
    }

    // Dynamic directory remapping and included builds need the Gradle settings evaluator.
    if (
        script === 'settings.gradle.kts' &&
        !/\b(projectDir|setProjectDir|includeBuild|includeFlat)\b/.test(context.source)
    ) {
        result.includedProjects = [];
    }

    for (const statement of namedChildren(context.root)) {
        if (statement.type !== 'call_expression' || statement.hasError) {
            continue;
        }

        const name = statement.namedChild(0)?.text;

        if (script === 'settings.gradle.kts' && name === 'include') {
            for (const value of argumentsOf(statement)) {
                const path = projectName(value);

                if (path) {
                    result.includedProjects?.push(path);
                }
            }

            continue;
        }

        if (script !== 'build.gradle.kts' || name !== 'dependencies') {
            continue;
        }

        const suffix = childOfType(statement, 'call_suffix');
        const lambda = suffix && childOfType(suffix, 'annotated_lambda');
        const body = lambda && childOfType(lambda, 'lambda_literal');
        const statements = body && childOfType(body, 'statements');

        for (const dependency of statements ? namedChildren(statements) : []) {
            const configuration = dependency.namedChild(0)?.text ?? '';

            if (
                dependency.type !== 'call_expression' ||
                !['api', 'implementation', 'compileOnly', 'testImplementation'].includes(configuration)
            ) {
                continue;
            }

            const [project] = argumentsOf(dependency);

            if (
                !project ||
                project.type !== 'call_expression' ||
                project.namedChild(0)?.text !== 'project'
            ) {
                continue;
            }

            const [argument] = argumentsOf(project);
            const path = argument && projectName(argument);

            if (path) {
                const site = moduleSite(dependency, path, 'project');

                site.data = { configuration };
                result.sites.push(site);
            }
        }
    }
}

export function gradleTarget(
    build: string,
    site: ModuleSite,
    context: ResolveContext,
): string | undefined {
    const settings = nearest(build, context, ['settings.gradle.kts', 'settings.gradle']);

    if (!settings) {
        return undefined;
    }

    const includes = (context.files.get(settings) as GradleExtraction | undefined)?.includedProjects;

    if (!includes?.includes(site.specifier)) {
        return undefined;
    }

    const folder = joinPath(directory(settings), site.specifier.slice(1).replaceAll(':', '/'));

    if (folder === undefined) {
        return undefined;
    }

    for (const filename of ['build.gradle.kts', 'build.gradle']) {
        const path = joinPath(folder, filename);

        if (path && Object.hasOwn(context.sources, path)) {
            return path;
        }
    }

    return undefined;
}
