declare module 'electron' {
  export interface IpcRendererEvent {
    sender: unknown
  }

  export const ipcRenderer: {
    invoke(channel: string, ...args: unknown[]): Promise<any>
    send(channel: string, ...args: unknown[]): void
    on(channel: string, listener: (event: IpcRendererEvent, ...args: any[]) => void): void
    removeListener(channel: string, listener: (...args: any[]) => void): void
  }

  export const contextBridge: {
    exposeInIsolatedWorld(worldId: number, apiKey: string, api: unknown): void
    exposeInMainWorld(apiKey: string, api: unknown): void
  }

  export const webFrame: {
    executeJavaScript(code: string): Promise<any>
    executeJavaScriptInIsolatedWorld(
      worldId: number,
      scripts: Array<{ code: string }>
    ): Promise<any>
  }

  export const clipboard: {
    writeText(text: string): void
    readText(): string
  }
}
