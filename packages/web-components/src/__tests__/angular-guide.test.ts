import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(__dirname, '../../../..');
const guide = readFileSync(path.join(root, 'docs/guides/angular.md'), 'utf8');

/** The ts code blocks of the guide, in order. */
function blocks(): string[] {
  return [...guide.matchAll(/```ts\n([\s\S]*?)```/g)].map((m) => m[1]);
}

// Minimal stand-ins for the parts of Angular the guide uses. Angular itself is not installed.
const ANGULAR_STUBS = `
declare module '@angular/core' {
  export interface SimpleChanges { [key: string]: unknown }
  export interface OnChanges { ngOnChanges(changes: SimpleChanges): void }
  export interface OnDestroy { ngOnDestroy(): void }
  export interface AfterViewInit { ngAfterViewInit(): void | Promise<void> }
  export class ElementRef<T = unknown> { nativeElement: T }
  export class TemplateRef<C = unknown> { createEmbeddedView(context: C): EmbeddedViewRef<C> }
  export class EmbeddedViewRef<C = unknown> { context: C; rootNodes: Node[]; detectChanges(): void; destroy(): void }
  export class ViewContainerRef { createEmbeddedView<C>(template: TemplateRef<C>, context?: C): EmbeddedViewRef<C> }
  export class EventEmitter<T = unknown> { emit(value?: T): void }
  export const CUSTOM_ELEMENTS_SCHEMA: { name: string };
  export const PLATFORM_ID: unique symbol;
  export function Component(meta: {
    selector: string;
    standalone?: boolean;
    imports?: unknown[];
    schemas?: unknown[];
    template?: string;
  }): ClassDecorator;
  export function Input(alias?: string): PropertyDecorator;
  export function Output(alias?: string): PropertyDecorator;
  export function ViewChild(selector: string): PropertyDecorator;
  export function Inject(token: unknown): ParameterDecorator;
}
declare module '@angular/common' {
  export function isPlatformBrowser(platformId: object): boolean;
}
`;

function compile(files: Record<string, string>): string[] {
  const host = ts.createCompilerHost({});
  const original = host.getSourceFile.bind(host);
  host.getSourceFile = (name, lang, ...rest) => {
    const key = path.basename(name);
    if (key in files && !name.includes('node_modules')) return ts.createSourceFile(name, files[key], lang, true);
    return original(name, lang, ...rest);
  };
  const fileExists = host.fileExists.bind(host);
  host.fileExists = (n) => path.basename(n) in files || fileExists(n);
  const readFile = host.readFile.bind(host);
  host.readFile = (n) => files[path.basename(n)] ?? readFile(n);

  const program = ts.createProgram({
    rootNames: Object.keys(files).map((f) => path.join(root, 'packages/web-components/src/__tests__', f)),
    options: {
      strict: true,
      noEmit: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
      experimentalDecorators: true,
      skipLibCheck: true,
      types: [],
      baseUrl: root,
      paths: {
        '@cobalt-grid/core': ['packages/core/src/index.ts'],
        '@cobalt-grid/web-components': ['packages/web-components/src/index.ts'],
      },
    },
    host,
  });
  return ts
    .getPreEmitDiagnostics(program)
    .filter((d) => !d.file || files[path.basename(d.file.fileName)] !== undefined || d.category === ts.DiagnosticCategory.Error)
    .filter((d) => !d.file || path.basename(d.file.fileName) in files)
    .map((d) => `${d.file ? path.basename(d.file.fileName) : ''}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
}

describe('Angular guide', () => {
  it('contains the component and a usage example', () => {
    const b = blocks();
    expect(b.length).toBeGreaterThanOrEqual(3);
    expect(b[0]).toContain('export class CobaltGridComponent');
  });

  it('type-checks against stub Angular types', () => {
    const [component, usage, templates] = blocks();
    const errors = compile({
      'angular-stubs.d.ts': ANGULAR_STUBS,
      'cobalt-grid.component.ts': component,
      'orders.component.ts': usage,
      'tickets.component.ts': templates,
    });
    expect(errors).toEqual([]);
  });

  it('fails when the component misuses the element API', () => {
    // Guards the guard: a wrong property name must be reported.
    const [component] = blocks();
    const broken = component.replace('el.columns = this.withTemplates();', 'el.nope = this.withTemplates();');
    expect(broken).not.toBe(component);
    const errors = compile({ 'angular-stubs.d.ts': ANGULAR_STUBS, 'cobalt-grid.component.ts': broken });
    expect(errors.join('\n')).toContain("'nope'");
  });
});
