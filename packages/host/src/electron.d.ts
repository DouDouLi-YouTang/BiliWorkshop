declare namespace Electron {
  interface ClientRequest {
    on(event: string, listener: (...args: any[]) => void): this
    abort(): void
    write(data: string | Buffer): void
    end(): void
    followRedirect(): void
  }
}

declare module 'electron' {
  export const app: {
    exit?(exitCode?: number): void
  }

  export const dialog: {
    showOpenDialog(options: {
      title?: string
      properties?: string[]
      filters?: Array<{ name: string; extensions: string[] }>
    }): Promise<{ canceled: boolean; filePaths: string[] }>
  }

  export const ipcMain: {
    handle(channel: string, listener: (...args: any[]) => any): void
    removeHandler(channel: string): void
    on(channel: string, listener: (...args: any[]) => void): void
  }

  export const net: {
    request(options: {
      url: string
      method: string
      session: unknown
      useSessionCookies: boolean
      headers?: Record<string, string>
      redirect: string
    }): Electron.ClientRequest
  }

  export const session: {
    defaultSession: unknown
  }

  export const shell: {
    openPath(path: string): Promise<string>
    openExternal?(url: string): Promise<void>
  }

  export const webContents: {
    getAllWebContents(): Array<{
      send(channel: string, ...args: unknown[]): void
      getURL(): string
      reload(): void
    }>
  }
}
