import type { Node } from 'web-tree-sitter';

import { directory, joinPath } from '../paths';
import type {
    Extraction,
    LanguageAdapter,
    ModuleSite,
    ParseContext,
    Resolution,
    ResolveContext,
} from '../plugin';
import { descendants, moduleSite } from '../syntax';
import { gradleTarget, inspectKotlinBuild } from './gradle';
import { fields, manifest, records } from './manifests';
import {
    append,
    cached,
    childOfType,
    declarationIndex,
    exportedNames,
    fileTarget,
    namedChildren,
    nearest,
    reason,
} from './shared';

const jvmFiles = (language: string): boolean => language === 'Java' || language === 'Kotlin';
const buildFiles = ['build.gradle.kts', 'build.gradle', 'pom.xml'];
const javaTypes = new Set([
    'class_declaration',
    'interface_declaration',
    'enum_declaration',
    'annotation_type_declaration',
    'record_declaration',
]);
const kotlinTypes = new Set([
    'class_declaration',
    'object_declaration',
    'type_alias',
    'function_declaration',
    'property_declaration',
]);

interface JvmExtraction extends Extraction {
    packagePrivate: string[];
    modulePrivate: string[];
    staticMembers: string[];
}

function hasModifier(node: Node, name: string): boolean {
    return childOfType(node, 'modifiers')?.children.some((modifier) => modifier?.text === name) ?? false;
}

function collectStaticMembers(type: Node, owner: string): string[] {
    const body = type.childForFieldName('body');
    const members: string[] = [];

    for (const member of body ? namedChildren(body) : []) {
        const implicitStatic =
            member.type === 'enum_constant' ||
            (type.type === 'interface_declaration' && member.type === 'constant_declaration');

        if ((!implicitStatic && !hasModifier(member, 'static')) || hasModifier(member, 'private')) {
            continue;
        }

        const declarations = ['field_declaration', 'constant_declaration'].includes(member.type)
            ? namedChildren(member).filter((child) => child.type === 'variable_declarator')
            : [member];

        for (const declaration of declarations) {
            const name = declaration.childForFieldName('name');

            if (name && !name.isMissing) {
                members.push(owner + '.' + name.text);
            }
        }
    }

    return members;
}

function extractJvm(context: ParseContext): Extraction {
    const { root, language } = context;
    const isJava = language === 'Java';
    const packageNode = childOfType(root, isJava ? 'package_declaration' : 'package_header');
    const namespace = packageNode
        ? (childOfType(packageNode, 'scoped_identifier', 'identifier')?.text ?? '')
        : '';
    const result: JvmExtraction = {
        namespace,
        exports: [],
        declarations: [],
        sites: [],
        packagePrivate: [],
        modulePrivate: [],
        staticMembers: [],
    };

    for (const node of namedChildren(root)) {
        if (!(isJava ? javaTypes : kotlinTypes).has(node.type)) {
            continue;
        }

        let nameNode =
            node.childForFieldName('name') ?? childOfType(node, 'type_identifier', 'simple_identifier');

        if (node.type === 'property_declaration') {
            const variable = childOfType(node, 'variable_declaration');

            nameNode = variable && childOfType(variable, 'simple_identifier');
        }

        if (nameNode && !nameNode.hasError && !nameNode.isMissing && !hasModifier(node, 'private')) {
            const qualified = namespace ? namespace + '.' + nameNode.text : nameNode.text;

            result.declarations!.push(qualified);

            if (isJava && !hasModifier(node, 'public')) {
                result.packagePrivate.push(qualified);
            } else if (!isJava && hasModifier(node, 'internal')) {
                result.modulePrivate.push(qualified);
            } else {
                result.exports.push(nameNode.text);
            }

            if (isJava) {
                result.staticMembers.push(...collectStaticMembers(node, qualified));
            }
        }
    }

    const importType = isJava ? 'import_declaration' : 'import_header';

    for (const node of descendants(root, new Set([importType]))) {
        const name = childOfType(node, 'scoped_identifier', 'identifier');

        if (!name || node.hasError || name.isMissing) {
            continue;
        }

        const wildcardNode = childOfType(node, 'asterisk', 'wildcard_import');
        const wildcard = Boolean(wildcardNode);
        const site = moduleSite(node, name.text + (wildcard ? '.*' : ''), 'import');

        if (!isJava) {
            // Kotlin grammar can attach the next declaration's KDoc to an import header.
            const last = childOfType(node, 'import_alias') ?? wildcardNode ?? name;

            site.expression = node.text.slice(0, last.endIndex - node.startIndex);
            site.endLine = last.endPosition.row + 1;
        }

        site.data = { static: String(node.children.some((token) => token?.type === 'static')) };
        result.sites.push(site);
    }

    if (!isJava) {
        inspectKotlinBuild(context, result);
    }

    exportedNames(result);

    return result;
}

function mavenCoordinates(path: string, context: ResolveContext): string | undefined {
    const project = fields(manifest(path, context).project);
    const group = project.groupId ?? fields(project.parent).groupId;
    const version = project.version ?? fields(project.parent).version;

    if (
        typeof group !== 'string' ||
        typeof version !== 'string' ||
        typeof project.artifactId !== 'string' ||
        [group, version, project.artifactId].some((value) => value.includes('$'))
    ) {
        return undefined;
    }

    return group + ':' + project.artifactId + ':' + version;
}

function mavenReferences(projectPath: string, context: ResolveContext): Set<string> {
    return cached(context, 'maven:deps:' + projectPath, () => {
        const references = new Set<string>();
        const project = fields(manifest(projectPath, context).project);

        for (const dependency of records(fields(project.dependencies).dependency)) {
            if (
                typeof dependency.groupId === 'string' &&
                typeof dependency.artifactId === 'string' &&
                typeof dependency.version === 'string' &&
                [undefined, 'compile', 'provided'].includes(dependency.scope as string | undefined) &&
                !dependency.classifier
            ) {
                references.add(
                    dependency.groupId + ':' + dependency.artifactId + ':' + dependency.version,
                );
            }
        }

        return references;
    });
}

function reactorRoots(path: string, context: ResolveContext): Set<string> {
    return cached(context, 'maven:reactor:' + path, () => {
        const reactors = new Set<string>([path]);

        for (const candidate of Object.keys(context.sources)) {
            if (!/(^|\/)pom\.xml$/.test(candidate)) {
                continue;
            }

            const modules = fields(fields(manifest(candidate, context).project).modules).module;
            const names = Array.isArray(modules) ? modules : [modules];

            if (
                names.some(
                    (name) =>
                        typeof name === 'string' &&
                        joinPath(directory(candidate), name + '/pom.xml') === path,
                )
            ) {
                reactors.add(candidate);
            }
        }

        return reactors;
    });
}

function accessibleJvmFile(from: string, target: string, context: ResolveContext): boolean {
    const fromBuild = nearest(from, context, buildFiles);
    const targetBuild = nearest(target, context, buildFiles);
    const sourceSet = /(?:^|\/)src\/([^/]+)\/(?:java|kotlin)\//;
    const targetSet = sourceSet.exec(target)?.[1];
    const fromSet = sourceSet.exec(from)?.[1];

    if (
        targetBuild &&
        targetSet !== 'main' &&
        (targetSet === undefined || fromSet !== targetSet || fromBuild !== targetBuild)
    ) {
        return false;
    }

    if (fromBuild === targetBuild) {
        return true;
    }

    if (fromBuild?.endsWith('build.gradle.kts') && targetBuild) {
        return (context.files.get(fromBuild)?.sites ?? []).some((reference) => {
            if (
                reference.form !== 'project' ||
                (reference.data?.configuration === 'testImplementation' && fromSet !== 'test')
            ) {
                return false;
            }

            return gradleTarget(fromBuild, reference, context) === targetBuild;
        });
    }

    if (!fromBuild?.endsWith('pom.xml') || !targetBuild?.endsWith('pom.xml')) {
        return false;
    }

    const coordinates = mavenCoordinates(targetBuild, context);
    const targetReactors = reactorRoots(targetBuild, context);
    const sharesReactor = [...reactorRoots(fromBuild, context)].some((parent) =>
        targetReactors.has(parent),
    );

    return (
        sharesReactor &&
        coordinates !== undefined &&
        mavenReferences(fromBuild, context).has(coordinates)
    );
}

function resolveJvm(site: ModuleSite, context: ResolveContext): Resolution {
    if (site.form === 'project') {
        const build = gradleTarget(context.path, site, context);

        if (!build) {
            return reason(
                site,
                'unresolved',
                'No literal Gradle include and conventional project directory',
                'project',
            );
        }

        return {
            status: 'internal',
            to: site.specifier,
            targetKind: 'project',
            members: [build],
            resolution: 'Kotlin DSL project dependency and matching literal settings include',
        };
    }

    const target = site.specifier.replace(/\.\*$/, '');
    const isWildcard = target !== site.specifier;
    const isStatic = site.data?.static === 'true';
    const index = declarationIndex(context, 'jvm:declarations', jvmFiles);

    function visibleSymbol(path: string, symbol: string): boolean {
        const extraction = context.files.get(path) as JvmExtraction | undefined;

        if (
            extraction?.packagePrivate?.includes(symbol) &&
            extraction.namespace !== context.files.get(context.path)?.namespace
        ) {
            return false;
        }

        if (
            extraction?.modulePrivate?.includes(symbol) &&
            nearest(path, context, buildFiles) !== nearest(context.path, context, buildFiles)
        ) {
            return false;
        }

        return accessibleJvmFile(context.path, path, context);
    }

    if (isStatic) {
        const owner = isWildcard ? target : target.split('.').slice(0, -1).join('.');
        const candidates = (index.get(owner) ?? []).filter((path) => {
            const extraction = context.files.get(path) as JvmExtraction | undefined;

            return (
                visibleSymbol(path, owner) &&
                (isWildcard || Boolean(extraction?.staticMembers?.includes(target)))
            );
        });

        if (candidates.length) {
            return fileTarget(site, candidates, 'Java static import declaring type');
        }
    } else if (isWildcard) {
        const packages = cached(context, 'jvm:packages', () => {
            const result = new Map<string, string[]>();

            for (const [path, extraction] of context.files) {
                if (extraction.namespace && jvmFiles(context.languageByPath.get(path) ?? '')) {
                    append(result, extraction.namespace, path);
                }
            }

            return result;
        });
        const members = (packages.get(target) ?? []).filter((path) =>
            accessibleJvmFile(context.path, path, context),
        );

        if (members.length) {
            return {
                status: 'internal',
                to: target,
                targetKind: 'package',
                resolution: 'Declared JVM package in visible source roots',
                members,
            };
        }
    } else {
        const matches = (index.get(target) ?? []).filter((path) => visibleSymbol(path, target));

        if (matches.length) {
            return fileTarget(site, matches, 'Fully qualified declaration in visible JVM source roots');
        }
    }

    if (/^(java|javax|kotlin)\./.test(target)) {
        return reason(site, 'external', 'JVM platform namespace outside this source tree', 'package');
    }

    return reason(site, 'unresolved', 'No matching declaration in visible JVM source roots');
}

export function jvmAdapter(language: 'Java' | 'Kotlin'): LanguageAdapter {
    return { id: language, extract: extractJvm, resolve: resolveJvm };
}
