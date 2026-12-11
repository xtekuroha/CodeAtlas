import { describe, expect, it } from 'vitest';

import { analyzeProject } from '../src/core/project';

describe('JVM source sets and qualified declarations', () => {
    it('traces literal Gradle Kotlin project dependencies from the build declaration to the included project', async () => {
        const sources = {
            'settings.gradle.kts': 'include(":app", ":core")',
            'app/build.gradle.kts': 'dependencies { implementation(project(":core")) }',
            'core/build.gradle.kts': '',
            'app/src/main/kotlin/App.kt': 'package app\nimport model.Item\nclass App\n',
            'core/src/main/kotlin/Item.kt': 'package model\nclass Item\n',
        };
        const analysis = await analyzeProject(sources);

        expect(analysis.edges).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    from: 'app/build.gradle.kts',
                    targetKind: 'project',
                    members: ['core/build.gradle.kts'],
                    expression: 'implementation(project(":core"))',
                }),
                expect.objectContaining({ specifier: 'model.Item', to: 'core/src/main/kotlin/Item.kt' }),
            ]),
        );

        const remapped = await analyzeProject({
            ...sources,
            'settings.gradle.kts':
                sources['settings.gradle.kts'] + '\nproject(":core").projectDir = file("alternate")',
        });

        expect(remapped.edges.filter((edge) => edge.status === 'internal')).toHaveLength(0);
    });

    it('checks Java static members and excludes package-private types outside their package', async () => {
        const analysis = await analyzeProject({
            'app/Use.java':
                'package app; import static model.Keys.ID; import static model.Keys.typo; import model.Hidden; public class Use {}',
            'model/Keys.java': 'package model; public class Keys { public static int ID = 1; }',
            'model/Hidden.java': 'package model; class Hidden {}',
        });

        expect(analysis.edges).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    specifier: 'model.Keys.ID',
                    status: 'internal',
                    to: 'model/Keys.java',
                }),
                expect.objectContaining({ specifier: 'model.Keys.typo', status: 'unresolved' }),
                expect.objectContaining({ specifier: 'model.Hidden', status: 'unresolved' }),
            ]),
        );
    });

    it('resolves cross-language declarations, preserves package targets, and excludes test-only classes', async () => {
        const analysis = await analyzeProject({
            'app/build.gradle.kts': '',
            'app/src/main/java/api/View.java': [
                'package api;',
                'import domain.Model;',
                'import domain.*;',
                'import domain.TestOnly;',
                'import java.util.List;',
                'public class View {}',
            ].join('\n'),
            'app/src/main/kotlin/domain/Main.kt': 'package domain\nclass Model\n',
            'app/src/test/java/domain/TestOnly.java': 'package domain; public class TestOnly {}',
            'other/build.gradle': '',
            'other/src/main/java/domain/Model.java': 'package domain; public class Model {}',
        });

        expect(analysis.edges).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    specifier: 'domain.Model',
                    to: 'app/src/main/kotlin/domain/Main.kt',
                    line: 2,
                    endLine: 2,
                    expression: 'import domain.Model;',
                    status: 'internal',
                }),
                expect.objectContaining({
                    specifier: 'domain.*',
                    to: 'domain',
                    targetKind: 'package',
                    members: ['app/src/main/kotlin/domain/Main.kt'],
                }),
                expect.objectContaining({ specifier: 'domain.TestOnly', status: 'unresolved' }),
                expect.objectContaining({ specifier: 'java.util.List', status: 'external' }),
            ]),
        );
    });

    it('handles Kotlin alias imports and multiple declarations without selecting a duplicate', async () => {
        const analysis = await analyzeProject({
            'Client.kt':
                'package view\nimport model.Data as Item\nimport model.Duplicate\nimport missing.Data\nclass Client\n',
            'A.kt': 'package model\nclass Data\nclass Duplicate\n',
            'Duplicate.java': 'package model; public class Duplicate {}',
        });

        expect(analysis.edges).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ specifier: 'model.Data', to: 'A.kt' }),
                expect.objectContaining({
                    specifier: 'model.Duplicate',
                    status: 'ambiguous',
                    candidates: ['A.kt', 'Duplicate.java'],
                }),
                expect.objectContaining({ specifier: 'missing.Data', status: 'unresolved' }),
            ]),
        );
    });

    it('allows a literal Maven reactor dependency and excludes unrelated artifacts', async () => {
        const pom = (name: string, extra = ''): string =>
            '<project><groupId>example</groupId><artifactId>' +
            name +
            '</artifactId><version>1.0</version>' +
            extra +
            '</project>';
        const analysis = await analyzeProject({
            'pom.xml': pom('root', '<modules><module>app</module><module>shared</module></modules>'),
            'app/pom.xml': pom(
                'app',
                '<dependencies><dependency><groupId>example</groupId><artifactId>shared</artifactId><version>1.0</version></dependency></dependencies>',
            ),
            'shared/pom.xml': pom('shared'),
            'other/pom.xml': pom('other'),
            'app/src/main/java/app/Use.java':
                'package app; import lib.Item; import other.Secret; public class Use {}',
            'shared/src/main/java/lib/Item.java': 'package lib; public class Item {}',
            'other/src/main/java/other/Secret.java': 'package other; public class Secret {}',
        });

        expect(analysis.edges).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    specifier: 'lib.Item',
                    status: 'internal',
                    to: 'shared/src/main/java/lib/Item.java',
                }),
                expect.objectContaining({ specifier: 'other.Secret', status: 'unresolved' }),
            ]),
        );
    });
});

describe('C# project scope', () => {
    it('follows unconditional ProjectReference and keeps namespaces as multiple-file targets', async () => {
        const analysis = await analyzeProject({
            'App/App.csproj':
                '<Project><ItemGroup><ProjectReference Include="../Lib/Lib.csproj" /></ItemGroup></Project>',
            'Lib/Lib.csproj': '<Project/>',
            'Other/Other.csproj': '<Project/>',
            'App/Start.cs':
                'using Services;\nusing Item = Services.Model;\nusing Other.Secret;\nusing System;\nclass Start {}',
            'Lib/One.cs': 'namespace Services; public class Model {}',
            'Lib/Two.cs': 'namespace Services { class Another {} }',
            'Other/X.cs': 'namespace Other.Secret; class Model {}',
        });

        expect(analysis.edges).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    specifier: 'Services',
                    targetKind: 'namespace',
                    members: ['Lib/One.cs', 'Lib/Two.cs'],
                }),
                expect.objectContaining({
                    specifier: 'Services.Model',
                    to: 'Lib/One.cs',
                    expression: 'using Item = Services.Model;',
                }),
                expect.objectContaining({ specifier: 'Other.Secret', status: 'unresolved' }),
                expect.objectContaining({ specifier: 'System', status: 'external' }),
            ]),
        );
    });
});

describe('PHP namespace resolution', () => {
    it('checks both Composer mapping and declaration, supports include anchoring, and reports dynamic paths', async () => {
        const analysis = await analyzeProject({
            'composer.json': JSON.stringify({ autoload: { 'psr-4': { 'App\\': 'src/' } } }),
            'composer.lock': JSON.stringify({
                packages: [{ autoload: { 'psr-4': { 'Vendor\\Tools\\': 'lib/' } } }],
            }),
            'src/Entry.php': [
                '<?php',
                'namespace App;',
                'use App\\Model\\{Item, Wrong};',
                'use Vendor\\Tools\\Helper;',
                "require __DIR__ . '/View.php';",
                'include $file;',
            ].join('\n'),
            'src/Model/Item.php': '<?php namespace App\\Model; class Item {}',
            'src/Model/Wrong.php': '<?php namespace Other; class Wrong {}',
            'src/View.php': '<?php namespace App; class View {}',
        });

        expect(analysis.edges).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ specifier: 'App\\Model\\Item', to: 'src/Model/Item.php' }),
                expect.objectContaining({ specifier: 'App\\Model\\Wrong', status: 'unresolved' }),
                expect.objectContaining({ specifier: 'Vendor\\Tools\\Helper', status: 'external' }),
                expect.objectContaining({
                    specifier: 'View.php',
                    to: 'src/View.php',
                    line: 5,
                    endLine: 5,
                }),
                expect.objectContaining({ specifier: '$file', status: 'dynamic' }),
            ]),
        );
    });
});

describe('Rust module declarations and Cargo paths', () => {
    it('traces crate/super paths from a crate root and checks local workspace dependencies', async () => {
        const sources = {
            'Cargo.toml':
                '[workspace]\nmembers = ["app", "utils"]\n[workspace.dependencies]\nutils = { path = "utils" }',
            'app/Cargo.toml':
                '[package]\nname="app"\nversion="1.0.0"\n[dependencies]\nutils.workspace = true\nserde="1"',
            'utils/Cargo.toml': '[package]\nname="utils"\nversion="1.0.0"',
            'utils/src/lib.rs': 'pub struct Helper;',
            'app/src/lib.rs': 'pub mod model;\npub mod view;\nuse crate::model::{Item as I, Missing};',
            'app/src/model.rs': 'pub struct Item;',
            'app/src/view/mod.rs': 'mod child;',
            'app/src/view/child.rs':
                'use super::super::model::Item;\nuse utils::Helper;\nuse serde::Serialize;\nuse std::fmt;',
            'app/src/unlisted.rs': 'pub struct Missing;',
        };
        const analysis = await analyzeProject(sources);

        expect(analysis.edges).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    from: 'app/src/lib.rs',
                    specifier: 'model',
                    to: 'app/src/model.rs',
                }),
                expect.objectContaining({ specifier: 'crate::model::Item', to: 'app/src/model.rs' }),
                expect.objectContaining({ specifier: 'crate::model::Missing', status: 'unresolved' }),
                expect.objectContaining({
                    specifier: 'super::super::model::Item',
                    to: 'app/src/model.rs',
                }),
                expect.objectContaining({ specifier: 'utils::Helper', to: 'utils/src/lib.rs' }),
                expect.objectContaining({ specifier: 'serde::Serialize', status: 'external' }),
                expect.objectContaining({ specifier: 'std::fmt', status: 'external' }),
            ]),
        );
    });

    it('leaves conflicting file layouts ambiguous and conditional declarations dynamic', async () => {
        const analysis = await analyzeProject({
            'src/lib.rs': 'mod both;\n#[cfg(unix)] mod platform;\n#[path = "alt.rs"] mod feature;',
            'src/both.rs': '',
            'src/both/mod.rs': '',
            'src/platform.rs': '',
            'src/alt.rs': '',
        });

        expect(analysis.edges).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    specifier: 'both',
                    status: 'ambiguous',
                    candidates: ['src/both.rs', 'src/both/mod.rs'],
                }),
                expect.objectContaining({ specifier: 'platform', status: 'dynamic' }),
                expect.objectContaining({ specifier: 'feature', status: 'internal', to: 'src/alt.rs' }),
            ]),
        );
    });
});

describe('Dart pubspec and directives', () => {
    it('maps local path packages, exports and parts while keeping configurable imports ambiguous', async () => {
        const analysis = await analyzeProject({
            'app/pubspec.yaml':
                'name: client\ndependencies:\n  library:\n    path: ../library\n  http: ^1.0.0',
            'library/pubspec.yaml': 'name: library',
            'app/lib/main.dart': [
                "import 'package:library/item.dart';",
                "import 'dart:io';",
                "import 'package:http/client.dart';",
                "import 'unknown.dart';",
                "export 'common.dart' if (dart.library.io) 'native.dart';",
                "part 'member.dart';",
                'class Example {}',
            ].join('\n'),
            'library/lib/item.dart': 'class Item {}',
            'app/lib/common.dart': '',
            'app/lib/native.dart': '',
            'app/lib/member.dart': "part of 'main.dart';",
        });

        expect(analysis.edges).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    specifier: 'package:library/item.dart',
                    to: 'library/lib/item.dart',
                }),
                expect.objectContaining({ specifier: 'package:http/client.dart', status: 'external' }),
                expect.objectContaining({ specifier: 'dart:io', status: 'external' }),
                expect.objectContaining({ specifier: 'unknown.dart', status: 'unresolved' }),
                expect.objectContaining({
                    form: 'export',
                    status: 'ambiguous',
                    candidates: ['app/lib/common.dart', 'app/lib/native.dart'],
                }),
                expect.objectContaining({ form: 'part', to: 'app/lib/member.dart' }),
                expect.objectContaining({ form: 'part_of', to: 'app/lib/main.dart' }),
            ]),
        );
    });
});

describe('narrow literal-file adapters', () => {
    it('resolves Ruby require_relative, keeps runtime load paths and interpolation explicit', async () => {
        const analysis = await analyzeProject({
            'lib/main.rb': 'require_relative "model"\nrequire "model"\nrequire_relative "#{name}"',
            'lib/model.rb': '',
        });

        expect(analysis.edges).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ form: 'require_relative', to: 'lib/model.rb' }),
                expect.objectContaining({ form: 'require', status: 'unresolved' }),
                expect.objectContaining({ form: 'require_relative', status: 'dynamic' }),
            ]),
        );
    });

    it('follows script-relative Bash source statements and never assumes a working directory', async () => {
        const analysis = await analyzeProject({
            'bin/run.sh': 'source "${BASH_SOURCE[0]%/*}/lib.sh"\n. ./lib.sh\nsource "$PLUGIN"',
            'bin/lib.sh': '',
        });

        expect(analysis.edges).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ form: 'source', to: 'bin/lib.sh', status: 'internal' }),
                expect.objectContaining({ form: '.', status: 'unresolved' }),
                expect.objectContaining({ form: 'source', status: 'dynamic' }),
            ]),
        );
    });

    it('resolves Zig file imports and distinguishes compiler modules and missing build configuration', async () => {
        const analysis = await analyzeProject({
            'src/main.zig':
                'const m = @import("lib.zig");\nconst std = @import("std");\nconst dep = @import("extras");',
            'src/lib.zig': '',
        });

        expect(analysis.edges).toEqual(
            expect.arrayContaining([
                expect.objectContaining({ specifier: 'lib.zig', to: 'src/lib.zig' }),
                expect.objectContaining({ specifier: 'std', status: 'external' }),
                expect.objectContaining({ specifier: 'extras', status: 'unresolved' }),
            ]),
        );
    });

    it('retains syntax diagnostics without inventing edges for malformed imports', async () => {
        const analysis = await analyzeProject({
            'Broken.java': 'package view; import ; class Broken {}',
            'Other.java': 'class Other {}',
        });

        expect(
            analysis.files.find((file) => file.path === 'Broken.java')?.diagnostics?.length,
        ).toBeGreaterThan(0);
        expect(analysis.edges).toHaveLength(0);
    });
});
