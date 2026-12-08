export type ThreadsInstance = { set(options: Record<string, unknown>): void; destroy(): void };
export const WebThreads: { mount(container: HTMLElement, options?: Record<string, unknown>): ThreadsInstance };
