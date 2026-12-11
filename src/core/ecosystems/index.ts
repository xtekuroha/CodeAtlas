import type { LanguageAdapter } from '../plugin';
import { dartAdapter } from './dart';
import { dotnetAdapter } from './dotnet';
import { jvmAdapter } from './jvm';
import { phpAdapter } from './php';
import { rustAdapter } from './rust';
import { rubyAdapter, shellAdapter, zigAdapter } from './scripts';

export function ecosystemAdapters(): LanguageAdapter[] {
    return [
        jvmAdapter('Java'),
        jvmAdapter('Kotlin'),
        dotnetAdapter,
        phpAdapter,
        rustAdapter,
        dartAdapter,
        rubyAdapter,
        shellAdapter,
        zigAdapter,
    ];
}
