import type { ManagerPermissionSet } from '../bridge'

export interface PermissionInfo {
  key: string
  label: string
  short: string
  description: string
  risky?: boolean
  domains?: string[]
}

export function permissionList(perms?: ManagerPermissionSet): PermissionInfo[] {
  const value = perms || ({} as ManagerPermissionSet)
  const list: PermissionInfo[] = []
  if (value.dom) {
    list.push({
      key: 'dom',
      label: '页面 DOM',
      short: 'DOM',
      description: '读写客户端页面 DOM，挂载按钮、面板或注入样式'
    })
  }
  if (value.player) {
    list.push({
      key: 'player',
      label: '播放器控制',
      short: '播放器',
      description: '读取视频进度与信息，执行跳转、播放/暂停与倍速控制'
    })
  }
  if (value.storage) {
    list.push({
      key: 'storage',
      label: '本地存储',
      short: '存储',
      description: '在插件专属目录中保存键值数据'
    })
  }
  if (value.ui) {
    list.push({
      key: 'ui',
      label: '界面组件',
      short: '界面',
      description: '使用工坊提供的 Toast、按钮与面板组件'
    })
  }
  if (value.antd) {
    list.push({
      key: 'antd',
      label: 'Ant 组件运行时',
      short: 'Ant',
      description: '在插件页面注入 Vue 3 + Antdv Next 完整运行时，可直接使用 Ant 组件'
    })
  }
  if (value.clipboard) {
    list.push({
      key: 'clipboard',
      label: '剪贴板',
      short: '剪贴板',
      description: '向系统剪贴板写入文本'
    })
  }
  if (Array.isArray(value.network) && value.network.length > 0) {
    const wildcard = value.network.includes('*')
    list.push({
      key: 'network',
      label: '网络访问',
      short: '网络',
      description: wildcard ? '可访问任意网络域名（高风险）' : '仅可访问 manifest 中声明的域名',
      risky: wildcard,
      domains: value.network
    })
  }
  return list
}

export function shortPermissionLabels(perms?: ManagerPermissionSet): string[] {
  return permissionList(perms).map((item) => item.short)
}

export function pageLabel(page: string): string {
  if (page === 'index.html' || page === 'index') return '主窗口'
  if (page === 'player.html' || page === 'player') return '播放器'
  return page
}

export function authorName(author: unknown): string {
  if (!author) return '未知作者'
  if (typeof author === 'string') return author.trim() || '未知作者'
  if (typeof author === 'object') {
    const name = (author as { name?: unknown }).name
    if (typeof name === 'string' && name.trim()) return name.trim()
  }
  return '未知作者'
}
