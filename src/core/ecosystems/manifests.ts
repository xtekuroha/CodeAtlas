import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { parse as parseToml } from 'smol-toml';
import { parseDocument } from 'yaml';

import type { ResolveContext } from '../plugin';
import { cached } from './shared';

export type Fields = Record<string, unknown>;

export function fields(value: unknown): Fields {
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
        return value as Fields;
    }

    return {};
}

export function records(value: unknown): Fields[] {
    if (value === undefined) {
        return [];
    }

    const values = Array.isArray(value) ? value : [value];

    return values.map(fields);
}

export function manifest(path: string | undefined, context: ResolveContext): Fields {
    if (path === undefined) {
        return {};
    }

    return cached(context, 'manifest:' + path, () => {
        const source = context.sources[path];

        if (!source || source.length > 512 * 1024) {
            return {};
        }

        try {
            if (path.endsWith('.toml')) {
                return fields(parseToml(source));
            }

            if (path.endsWith('.yaml')) {
                const document = parseDocument(source, { schema: 'core', customTags: [] });

                if (document.errors.length || document.warnings.length) {
                    return {};
                }

                return fields(document.toJS({ maxAliasCount: 0 }));
            }

            if (path.endsWith('.json')) {
                return fields(JSON.parse(source));
            }

            if (/<!DOCTYPE|<!ENTITY/i.test(source) || XMLValidator.validate(source) !== true) {
                return {};
            }

            const parser = new XMLParser({
                ignoreAttributes: false,
                parseTagValue: false,
                processEntities: false,
                maxNestedTags: 64,
            });

            return fields(parser.parse(source));
        } catch {
            // Generated manifests and partial working trees may contain invalid metadata.
            return {};
        }
    });
}
