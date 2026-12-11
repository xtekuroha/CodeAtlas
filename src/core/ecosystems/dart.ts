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
import { fields, manifest } from './manifests';
import { childOfType, literal, localFile, namedChildren, nearest, reason } from './shared';

function extract({ root }: ParseContext): Extraction {
    const result: Extraction = { exports: [], sites: [] };
    const directives = new Set([
        'library_import',
        'library_export',
        'part_directive',
        'part_of_directive',
    ]);

    for (const node of descendants(root, directives)) {
        if (node.hasError) {
            continue;
        }

        const uris = descendants(node, new Set(['uri'])).map((uri) => literal(uri.text));
        const first = uris[0];
        const form = node.type.replace(/^library_/, '').replace('_directive', '');
        const site = moduleSite(node, first ?? node.text, form);

        if (!first || uris.some((uri) => uri === undefined || uri.includes('$'))) {
            site.dynamic = node.type !== 'part_of_directive';
            site.data = { namedLibrary: String(node.type === 'part_of_directive') };
        } else if (uris.length > 1) {
            site.data = { alternatives: JSON.stringify(uris) };
        }

        result.sites.push(site);
    }

    for (const node of namedChildren(root)) {
        const name = node.childForFieldName('name') ?? childOfType(node, 'type_identifier');

        if (
            name &&
            !name.isMissing &&
            !name.text.startsWith('_') &&
            ['class_definition', 'enum_declaration', 'mixin_declaration'].includes(node.type)
        ) {
            result.exports.push(name.text);
        }
    }

    return result;
}

function resolveUri(site: ModuleSite, context: ResolveContext): Resolution {
    const uri = site.specifier;

    if (uri.startsWith('dart:') || /^https?:\/\//.test(uri)) {
        return reason(site, 'external', 'Dart SDK or absolute network library URI', 'package');
    }

    if (!uri.startsWith('package:')) {
        return localFile(
            site,
            context,
            directory(context.path),
            uri,
            'Dart URI relative to the importing library',
        );
    }

    const match = /^package:([a-z][a-z0-9_]*)\/(.+)$/.exec(uri);
    const pubspec = nearest(context.path, context, ['pubspec.yaml']);

    if (
        !match ||
        !pubspec ||
        match[2].split('/').some((part) => !part || part === '.' || part === '..')
    ) {
        return reason(
            site,
            'unresolved',
            'Package URI requires a valid package name and pubspec.yaml',
            'package',
        );
    }

    const [, name, suffix] = match;
    const project = manifest(pubspec, context);
    let packageRoot = directory(pubspec);

    if (project.name !== name) {
        const dependencies = {
            ...fields(project.dependencies),
            ...fields(project.dev_dependencies),
            ...fields(project.dependency_overrides),
        };

        if (!Object.hasOwn(dependencies, name)) {
            return reason(site, 'unresolved', 'Package is absent from the current pubspec', 'package');
        }

        const localPath = fields(dependencies[name]).path;

        if (typeof localPath !== 'string') {
            return reason(site, 'external', 'Dependency declared in pubspec.yaml', 'package');
        }

        const manifestPath = joinPath(packageRoot, localPath + '/pubspec.yaml');

        if (!manifestPath || manifest(manifestPath, context).name !== name) {
            return reason(
                site,
                'unresolved',
                'Local pubspec path or package name could not be verified',
                'package',
            );
        }

        packageRoot = directory(manifestPath);
    }

    return localFile(
        site,
        context,
        packageRoot,
        'lib/' + suffix,
        'Dart lib/ path verified against pubspec package identity',
    );
}

function resolve(site: ModuleSite, context: ResolveContext): Resolution {
    if (site.dynamic) {
        return reason(site, 'dynamic', 'Nonliteral Dart library URI');
    }

    if (site.data?.namedLibrary === 'true') {
        return reason(
            site,
            'unresolved',
            'Named part-of libraries require a library declaration context',
        );
    }

    if (site.data?.alternatives) {
        const alternatives = JSON.parse(site.data.alternatives) as string[];
        const candidates = alternatives.map(
            (specifier) => resolveUri({ ...site, specifier }, context).to,
        );

        return {
            ...reason(
                site,
                'ambiguous',
                'Conditional Dart library URI depends on the target environment',
            ),
            candidates,
        };
    }

    return resolveUri(site, context);
}

export const dartAdapter: LanguageAdapter = { id: 'Dart', extract, resolve };
