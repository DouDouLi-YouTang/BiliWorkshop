import cssText from './styles.css?inline'
import jumpIconSvg from './assets/jump-preview.svg?raw'
import { mountManager } from './index'
import type {
  ManagerBridge,
  ManagerPlugin,
  ManagerPluginSettings,
  ManagerSettingsSchema
} from './bridge'
import { APP_VERSION } from './lib/version'

const jumpIcon =
  'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(jumpIconSvg)

const categoryOptions = [
  { label: '自动', value: 'auto' },
  { label: '手动提示', value: 'manual' },
  { label: '仅标记', value: 'mark' },
  { label: '关闭', value: 'disabled' }
]

const markOnlyOptions = categoryOptions.filter((item) =>
  ['mark', 'disabled'].includes(String(item.value))
)

const categorySelectOptions = [
  { label: '赞助广告', value: 'sponsor' },
  { label: '自我推广', value: 'selfpromo' },
  { label: '独占内容', value: 'exclusive_access' },
  { label: '三连提醒', value: 'interaction' },
  { label: '高能时刻', value: 'poi_highlight' },
  { label: '片头', value: 'intro' },
  { label: '片尾', value: 'outro' },
  { label: '预告 / 回顾', value: 'preview' },
  { label: '填充内容', value: 'padding' },
  { label: '闲聊跑题', value: 'filler' },
  { label: '非音乐部分', value: 'music_offtopic' },
  { label: '惊吓片段', value: 'jumpscare' },
  { label: 'AIGC 生成内容', value: 'aigc' }
]

const jumpSettingsSchema: ManagerSettingsSchema = {
  version: 1,
  sourceStorageKey: 'jump:config:v2',
  groups: [
    {
      id: 'categories',
      label: '分类',
      sections: [
        {
          title: '全局行为',
          fields: [
            {
              key: 'autoSkip',
              type: 'boolean',
              label: '自动跳过',
              description: '启用自动跳过；关闭后只显示手动提示。',
              default: true
            },
            {
              key: 'showNotice',
              type: 'boolean',
              label: '提示卡片',
              description: '显示跳过提示与投票按钮。',
              default: true
            },
            {
              key: 'noticeDuration',
              type: 'number',
              label: '提示显示时长（秒）',
              default: 5,
              min: 1,
              max: 30,
              step: 1
            },
            {
              key: 'minDuration',
              type: 'number',
              label: '最短片段时长（秒）',
              default: 1,
              min: 0,
              max: 30,
              step: 0.5
            },
            {
              key: 'speedUpEnabled',
              type: 'boolean',
              label: '倍速跳过',
              description: '启用倍速播放代替直接跳过。',
              default: false
            },
            {
              key: 'speedUpMax',
              type: 'number',
              label: '最高倍速',
              default: 3,
              min: 1.1,
              max: 16,
              step: 0.1,
              disabledWhen: { key: 'speedUpEnabled', equals: false }
            },
            {
              key: 'muteEnabled',
              type: 'boolean',
              label: '静音片段',
              description: '自动静音惊吓等片段。',
              default: true
            },
            {
              key: 'skipOnSeek',
              type: 'boolean',
              label: '拖动进度条',
              description: '拖入片段时仍允许自动处理。',
              default: true
            },
            {
              key: 'thumbnailLabels',
              type: 'boolean',
              label: '缩略图标签',
              description: '在首页视频卡片上显示空降分类标签。',
              default: true
            },
            {
              key: 'portPill',
              type: 'boolean',
              label: '搬运联动提示',
              description: '在视频简介中提示发现的搬运原视频。',
              default: true
            }
          ]
        },
        {
          title: '分类与处理方式',
          description: '整片标签只展示、不参与区间跳过。',
          fields: [
            {
              key: 'categoryModes',
              type: 'options',
              label: '分类策略',
              default: {
                sponsor: 'auto',
                selfpromo: 'manual',
                exclusive_access: 'mark',
                interaction: 'manual',
                poi_highlight: 'manual',
                intro: 'auto',
                outro: 'manual',
                preview: 'manual',
                padding: 'manual',
                filler: 'manual',
                music_offtopic: 'manual',
                jumpscare: 'auto',
                aigc: 'mark'
              },
              items: [
                {
                  key: 'sponsor',
                  label: '赞助广告',
                  description: '恰饭口播、品牌赞助、商单推广',
                  color: '#00a1d6',
                  options: categoryOptions
                },
                {
                  key: 'selfpromo',
                  label: '自我推广',
                  description: 'UP 主自己的商品、周边、二店或其它频道',
                  color: '#00c2a8',
                  options: categoryOptions
                },
                {
                  key: 'exclusive_access',
                  label: '独占内容',
                  description: '仅在会员、提前观看或独家渠道提供的内容（整片标签）',
                  color: '#f59e0b',
                  options: markOnlyOptions
                },
                {
                  key: 'interaction',
                  label: '三连提醒',
                  description: '求点赞、投币、收藏、关注、转发',
                  color: '#fb7299',
                  options: categoryOptions
                },
                {
                  key: 'poi_highlight',
                  label: '高能时刻',
                  description: '精彩片段与高能点，支持一键跳转',
                  color: '#e056fd',
                  options: categoryOptions
                },
                {
                  key: 'intro',
                  label: '片头',
                  description: '开场动画、片头曲、频道开场',
                  color: '#8b5cf6',
                  options: categoryOptions
                },
                {
                  key: 'outro',
                  label: '片尾',
                  description: '片尾动画、鸣谢、下期预告与结束语',
                  color: '#6366f1',
                  options: categoryOptions
                },
                {
                  key: 'preview',
                  label: '预告 / 回顾',
                  description: '本集预告、上集回顾、内容速览',
                  color: '#14b8a6',
                  options: categoryOptions
                },
                {
                  key: 'padding',
                  label: '填充内容',
                  description: '与正片无关的填充、黑屏、静帧',
                  color: '#64748b',
                  options: categoryOptions
                },
                {
                  key: 'filler',
                  label: '闲聊跑题',
                  description: '与主题无关的闲聊、玩笑、支线话题',
                  color: '#f97316',
                  options: categoryOptions
                },
                {
                  key: 'music_offtopic',
                  label: '非音乐部分',
                  description: '音乐视频中与音乐无关的部分',
                  color: '#22c55e',
                  options: categoryOptions
                },
                {
                  key: 'jumpscare',
                  label: '惊吓片段',
                  description: '突然出现的高音量或惊吓画面，仅静音处理',
                  color: '#ef4444',
                  options: categoryOptions
                },
                {
                  key: 'aigc',
                  label: 'AIGC 生成内容',
                  description: '整片使用 AI 生成配音、文案、画面或综合内容（整片标签）',
                  color: '#a855f7',
                  options: markOnlyOptions
                }
              ]
            }
          ]
        }
      ]
    },
    {
      id: 'rules',
      label: '规则',
      sections: [
        {
          title: '赞助商正则规则',
          description: '匹配视频标题、简介或页面文本；命中后标记为对应分类，仅保存在本地。',
          fields: [
            {
              key: 'regexRules',
              type: 'records',
              label: '正则规则',
              default: [],
              addLabel: '添加规则',
              defaultItem: { enabled: true, pattern: '', category: 'sponsor', flags: 'i' },
              columns: [
                { key: 'enabled', label: '启用', type: 'boolean', width: 66 },
                {
                  key: 'pattern',
                  label: '正则表达式',
                  type: 'text',
                  width: 270,
                  placeholder: '如 恰饭|赞助'
                },
                {
                  key: 'category',
                  label: '分类',
                  type: 'select',
                  width: 170,
                  options: categorySelectOptions
                },
                { key: 'flags', label: '标志', type: 'text', width: 82, placeholder: 'i' }
              ]
            }
          ]
        },
        {
          title: 'UP 主片头跳过规则',
          description: '为指定 UID 的 UP 主自动跳过开头秒数，每个视频只自动跳过一次。',
          fields: [
            {
              key: 'uploaderRules',
              type: 'records',
              label: 'UP 主规则',
              default: [],
              addLabel: '添加规则',
              defaultItem: { enabled: true, uid: '', seconds: 5 },
              columns: [
                { key: 'enabled', label: '启用', type: 'boolean', width: 66 },
                { key: 'uid', label: 'UP 主 UID', type: 'text', width: 220, placeholder: '数字 UID' },
                {
                  key: 'seconds',
                  label: '跳过秒数',
                  type: 'number',
                  width: 150,
                  min: 0,
                  max: 600,
                  step: 1
                }
              ]
            }
          ]
        },
        {
          title: '快捷键',
          fields: [
            { key: 'hotkeys.toggle', type: 'text', label: '打开 / 收起面板', default: 'Alt+J', placeholder: '如 Alt+J' },
            { key: 'hotkeys.skip', type: 'text', label: '跳过当前片段', default: 'Alt+S', placeholder: '如 Alt+S' },
            { key: 'hotkeys.undo', type: 'text', label: '撤销上一次跳过', default: 'Alt+Z' },
            { key: 'hotkeys.submit', type: 'text', label: '打开提交片段', default: 'Alt+U' },
            { key: 'hotkeys.highlight', type: 'text', label: '跳到下一个高能时刻', default: 'Alt+H' }
          ]
        }
      ]
    },
    {
      id: 'lists',
      label: '名单',
      sections: [
        {
          title: '白名单',
          description: '白名单视频不会自动跳过，也不会弹出提示。',
          fields: [
            {
              key: 'whitelist',
              type: 'tags',
              label: '视频 BV 号',
              default: [],
              pattern: '^BV[0-9A-Za-z]{10}$',
              patternMessage: '请输入 12 位 BV 号，例如 BV1xx411c7mD',
              placeholder: '输入 BV 号',
              addLabel: '加入白名单'
            }
          ]
        },
        {
          title: '搬运视频联动',
          description: '把搬运视频映射到原视频 BV，空降数据将按原视频查询。',
          fields: [
            {
              key: 'portMap',
              type: 'map',
              label: '原视频映射',
              default: {},
              keyLabel: '当前视频 BV',
              valueLabel: '原视频 BV',
              keyPattern: '^BV[0-9A-Za-z]{10}$',
              keyPatternMessage: 'BV 号应为 12 位，以前缀 BV 开头。',
              keyPlaceholder: 'BV1xx...',
              valuePlaceholder: 'BV1yy...'
            }
          ]
        },
        {
          title: 'AI 字幕语义（本地回退）',
          description:
            '社区数据为空时，可把字幕发送到自定义 OpenAI 兼容接口识别片段。API Key 只保存在本地，默认关闭。',
          fields: [
            {
              key: 'llmEnabled',
              type: 'boolean',
              label: '启用 LLM 识别',
              description: '开启后会把字幕文本发送到以下接口。',
              default: false
            },
            {
              key: 'llmEndpoint',
              type: 'text',
              label: 'Endpoint',
              default: 'https://api.openai.com/v1/chat/completions',
              placeholder: 'https://api.openai.com/v1/chat/completions',
              disabledWhen: { key: 'llmEnabled', equals: false }
            },
            {
              key: 'llmModel',
              type: 'text',
              label: '模型',
              default: 'gpt-4o-mini',
              placeholder: 'gpt-4o-mini',
              disabledWhen: { key: 'llmEnabled', equals: false }
            },
            {
              key: 'llmApiKey',
              type: 'password',
              label: 'API Key',
              description: '只保存在本地，不会上传到 BiliWorkshop。',
              default: '',
              placeholder: '只保存在本地',
              disabledWhen: { key: 'llmEnabled', equals: false }
            }
          ]
        }
      ]
    },
    {
      id: 'data',
      label: '数据',
      sections: [
        {
          title: '社区服务器',
          description: '按顺序尝试主服务器与镜像服务器。官方节点列表不可用时不影响手动填写的地址。',
          fields: [
            {
              key: 'serverUrl',
              type: 'text',
              label: '主服务器',
              default: 'https://bsb.prts.cc',
              placeholder: 'https://bsb.prts.cc'
            },
            {
              key: 'mirrorUrls',
              type: 'tags',
              label: '镜像服务器',
              default: ['https://bsb.mugendaimewtype.com'],
              pattern: '^https?://',
              patternMessage: '镜像地址需要以 http:// 或 https:// 开头',
              placeholder: 'https://mirror.example.com',
              addLabel: '添加镜像'
            }
          ],
          actions: [
            { id: 'refresh-servers', label: '从官方节点列表刷新' },
            { id: 'clear-cache', label: '清除本地缓存' }
          ]
        },
        {
          title: '贡献统计',
          description: '统计保存在本地运行数据中，与设置分开保存。',
          actions: [
            { id: 'stats-summary', label: '刷新统计', variant: 'text', autoRun: true },
            {
              id: 'reset-stats',
              label: '清零统计',
              danger: true,
              confirm: '确认清零已跳过片段和累计节省时间？'
            }
          ]
        },
        {
          title: '备份与同步',
          description:
            '支持 WebDAV 云端备份，也可以直接导入导出设置 JSON。运行统计不会包含在设置备份中。',
          fields: [
            {
              key: 'webdav.url',
              type: 'text',
              label: 'WebDAV 地址（完整文件 URL）',
              default: '',
              placeholder: 'https://dav.example.com/biliworkshop/jump.json'
            },
            { key: 'webdav.username', type: 'text', label: '用户名', default: '' },
            { key: 'webdav.password', type: 'password', label: '密码 / 应用密码', default: '' }
          ],
          actions: [
            { id: 'webdav-backup', label: '备份到 WebDAV' },
            { id: 'webdav-restore', label: '从 WebDAV 恢复', confirm: '恢复会覆盖当前设置，继续吗？' },
            { id: 'export-config', label: '导出配置', copyable: true },
            {
              id: 'import-config',
              label: '导入配置',
              input: {
                type: 'textarea',
                label: '配置 JSON',
                placeholder: '粘贴之前导出的配置 JSON',
                required: true
              }
            }
          ]
        }
      ]
    },
    {
      id: 'about',
      label: '关于',
      sections: [
        {
          title: '空降助手',
          fields: [
            {
              type: 'info',
              title: '数据源与隐私',
              content:
                '社区数据优先（哈希前缀查询 + cid 过滤），随后是 AI 字幕 LLM、规则和本地弹幕兜底。BVID 只以 SHA-256 前缀离开客户端；不收集遥测；匿名 userID 只保存在本地。'
            },
            {
              type: 'info',
              title: '开源与署名',
              content:
                '本插件基于 BilibiliSponsorBlock 社区分支（https://github.com/BilibiliSponsorBlock/plugin）的功能与图标复刻，遵循 GNU GPL v3。原始图标文件随插件 assets 目录分发。'
            }
          ]
        }
      ]
    }
  ]
}

const initialJumpSettings: Record<string, unknown> = {
  autoSkip: true,
  showNotice: true,
  noticeDuration: 5,
  minDuration: 1,
  speedUpEnabled: false,
  speedUpMax: 3,
  muteEnabled: true,
  skipOnSeek: true,
  thumbnailLabels: true,
  portPill: true,
  categoryModes: {
    sponsor: 'auto',
    selfpromo: 'manual',
    exclusive_access: 'mark',
    interaction: 'manual',
    poi_highlight: 'manual',
    intro: 'auto',
    outro: 'manual',
    preview: 'manual',
    padding: 'manual',
    filler: 'manual',
    music_offtopic: 'manual',
    jumpscare: 'auto',
    aigc: 'mark'
  },
  regexRules: [],
  uploaderRules: [],
  hotkeys: { toggle: 'Alt+J', skip: 'Alt+S', undo: 'Alt+Z', submit: 'Alt+U', highlight: 'Alt+H' },
  whitelist: [],
  portMap: {},
  llmEnabled: false,
  llmEndpoint: 'https://api.openai.com/v1/chat/completions',
  llmModel: 'gpt-4o-mini',
  llmApiKey: '',
  serverUrl: 'https://bsb.prts.cc',
  mirrorUrls: ['https://bsb.mugendaimewtype.com'],
  webdav: { url: '', username: '', password: '' }
}

const mockSettings = new Map<string, Record<string, unknown>>([
  ['biliworkshop.jump', initialJumpSettings]
])

const params = new URLSearchParams(window.location.search)
const theme = params.get('theme') === 'dark' ? 'dark' : 'light'

const host = document.getElementById('app') as HTMLElement
host.style.display = 'block'
host.style.position = 'relative'
host.style.height = '100vh'

const lightVars: Record<string, string> = {
  '--bg1': '#ffffff',
  '--bg2': '#f6f7f8',
  '--bg3': '#f1f2f3',
  '--text1': '#18191c',
  '--text2': '#61666d',
  '--text3': '#9499a0',
  '--line_regular': '#e3e5e7',
  '--line_light': '#f1f2f3',
  '--brand_blue': '#00aeec'
}

const darkVars: Record<string, string> = {
  '--bg1': '#1b1d20',
  '--bg2': '#111214',
  '--bg3': '#292b2f',
  '--text1': '#f1f2f3',
  '--text2': '#aeb3b9',
  '--text3': '#7b8086',
  '--line_regular': '#34373c',
  '--line_light': '#26282b',
  '--brand_blue': '#00aeec'
}

const themeVars = theme === 'dark' ? darkVars : lightVars
for (const [key, value] of Object.entries(themeVars)) host.style.setProperty(key, value)

let plugins: ManagerPlugin[] = [
  {
    id: 'biliworkshop.jump',
    name: '空降坐标',
    version: '0.1.0',
    description: '社区数据优先、字幕语义与本地弹幕兜底的跳过/跳转助手，支持自定义时间线与原生进度条标记。',
    author: { name: 'BiliWorkshop' },
    license: 'GPL-3.0-only',
    icon: jumpIcon,
    entry: 'renderer.js',
    pages: ['index.html', 'player.html'],
    settings: jumpSettingsSchema,
    permissions: {
      dom: true,
      player: true,
      storage: true,
      ui: true,
      clipboard: false,
      network: ['bsb.prts.cc', 'bsb.mugendaimewtype.com', 'api.bilibili.com', 'aisubtitle.hdslb.com', '*']
    },
    dir: 'C:\\Users\\demo\\AppData\\Roaming\\BiliWorkshop\\plugins\\biliworkshop.jump',
    source: 'installed',
    enabled: true
  },
  {
    id: 'biliworkshop.hello',
    name: 'Hello',
    version: '0.3.2',
    description: '最小示例插件，用于验证隔离世界 API、存储与界面提示。',
    author: { name: 'BiliWorkshop' },
    license: 'MIT',
    entry: 'renderer.js',
    pages: ['index.html', 'player.html'],
    permissions: {
      dom: true,
      player: true,
      storage: true,
      ui: true,
      clipboard: false,
      network: []
    },
    dir: 'C:\\Users\\demo\\AppData\\Roaming\\BiliWorkshop\\plugins-dev\\hello',
    source: 'dev',
    enabled: true
  },
  {
    id: 'biliworkshop.danmaku-plus',
    name: '弹幕增强',
    version: '0.3.2',
    description: '为播放器增加弹幕高亮、关键词屏蔽与快捷发送面板。',
    author: { name: '示例作者' },
    license: 'MIT',
    entry: 'renderer.js',
    pages: ['player.html'],
    permissions: {
      dom: true,
      player: false,
      storage: true,
      ui: true,
      clipboard: false,
      network: []
    },
    dir: 'C:\\Users\\demo\\AppData\\Roaming\\BiliWorkshop\\plugins\\biliworkshop.danmaku-plus',
    source: 'installed',
    enabled: false
  },
  {
    id: 'biliworkshop.mini-player',
    name: '迷你播放器',
    version: '0.1.4',
    description: '把当前视频收进一个小窗，支持置顶、透明度与进度控制。',
    author: { name: '示例作者' },
    license: 'MIT',
    entry: 'renderer.js',
    pages: ['index.html', 'player.html'],
    permissions: {
      dom: true,
      player: true,
      storage: true,
      ui: true,
      clipboard: false,
      network: []
    },
    dir: 'C:\\Users\\demo\\AppData\\Roaming\\BiliWorkshop\\plugins\\biliworkshop.mini-player',
    source: 'installed',
    enabled: true
  }
]

const logs: Record<string, string> = {
  'biliworkshop.jump':
    '[2026-12-15T00:20:11.021Z] jump loaded dom=object player=object storage=object http=object\n[2026-12-15T00:20:13.482Z] jump llm cues=400 chars=10328 segments=2 error=\n[2026-12-15T00:21:04.120Z] jump xml danmaku cid=44384715145 items=2338',
  'biliworkshop.hello':
    '[2026-12-15T00:20:11.021Z] hello loaded\n[2026-12-15T00:20:12.204Z] hello marker=true node=yes'
}

let mockMirrors = { registryMirrors: [] as string[], githubMirrors: [] as string[] }
const mockProgressListeners = new Set<(progress: any) => void>()

const mockBridge: ManagerBridge = {
  async listPlugins() {
    await new Promise((resolve) => setTimeout(resolve, 180))
    return plugins.map((plugin) => ({ ...plugin }))
  },
  async setEnabled(id, enabled) {
    plugins = plugins.map((plugin) => (plugin.id === id ? { ...plugin, enabled } : plugin))
    return plugins.map((plugin) => ({ ...plugin }))
  },
  async uninstall(id) {
    plugins = plugins.filter((plugin) => plugin.id !== id || plugin.source === 'dev')
    return plugins.map((plugin) => ({ ...plugin }))
  },
  async pickInstall() {
    await new Promise((resolve) => setTimeout(resolve, 300))
    if (!plugins.some((plugin) => plugin.id === 'biliworkshop.demo-new')) {
      plugins = [
        ...plugins,
        {
          id: 'biliworkshop.demo-new',
          name: '新安装的插件',
          version: '0.1.0',
          description: '通过本地 zip 包安装的示例插件。',
          author: { name: '社区作者' },
          license: 'MIT',
          entry: 'renderer.js',
          pages: ['index.html'],
          permissions: { dom: true, player: false, storage: true, ui: true, clipboard: false, network: [] },
          dir: 'C:\\Users\\demo\\AppData\\Roaming\\BiliWorkshop\\plugins\\biliworkshop.demo-new',
          source: 'installed',
          enabled: true
        }
      ]
    }
    return plugins.map((plugin) => ({ ...plugin }))
  },
  async versions() {
    return { host: APP_VERSION, client: '1.21.1', electron: '22.3.27' }
  },
  async pluginLog(id) {
    await new Promise((resolve) => setTimeout(resolve, 120))
    return logs[id] || ''
  },
  async openDataDir() {},
  async openLogsDir() {},
  async copyText(text) {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      // Ignore clipboard failures in preview.
    }
  },
  async getPluginSettings(id): Promise<ManagerPluginSettings> {
    const plugin = plugins.find((item) => item.id === id)
    if (!plugin?.settings) throw new Error('插件未声明设置')
    return {
      pluginId: id,
      schema: plugin.settings,
      values: JSON.parse(JSON.stringify(mockSettings.get(id) || {})) as Record<string, unknown>,
      enabled: plugin.enabled,
      availableActions: plugin.enabled
        ? [
            'refresh-servers',
            'clear-cache',
            'stats-summary',
            'reset-stats',
            'webdav-backup',
            'webdav-restore',
            'export-config',
            'import-config'
          ]
        : []
    }
  },
  async updatePluginSettings(id, patch) {
    mockSettings.set(id, {
      ...(mockSettings.get(id) || {}),
      ...(JSON.parse(JSON.stringify(patch)) as Record<string, unknown>)
    })
    return mockBridge.getPluginSettings(id)
  },
  async runPluginSettingAction(id, actionId, input) {
    const plugin = plugins.find((item) => item.id === id)
    if (!plugin?.enabled) throw new Error('插件未启用')
    if (actionId === 'stats-summary') return '已跳过 12 个片段，累计节省约 4 分 36 秒。'
    if (actionId === 'reset-stats') return '已清零贡献统计。'
    if (actionId === 'refresh-servers') return '已更新 3 个节点。'
    if (actionId === 'clear-cache') return '已清除社区、标签与本地缓存。'
    if (actionId === 'export-config') return JSON.stringify(mockSettings.get(id) || {}, null, 2)
    if (actionId === 'import-config') {
      if (!input?.trim()) throw new Error('请填写配置 JSON')
      const parsed = JSON.parse(input) as Record<string, unknown>
      mockSettings.set(id, { ...(mockSettings.get(id) || {}), ...parsed })
      return '导入成功，设置已立即生效。'
    }
    if (actionId === 'webdav-backup') return '已备份到 WebDAV。'
    if (actionId === 'webdav-restore') return '已从 WebDAV 恢复设置。'
    return '操作完成'
  },
  paths() {
    return {
      dataDir: 'C:\\Users\\demo\\AppData\\Roaming\\BiliWorkshop',
      devPluginsDir: 'C:\\Users\\demo\\AppData\\Roaming\\BiliWorkshop\\plugins-dev',
      logsDir: 'C:\\Users\\demo\\AppData\\Roaming\\BiliWorkshop\\logs'
    }
  },
  close() {},
  async storeCatalog() {
    await new Promise((resolve) => setTimeout(resolve, 220))
    const meta = (label: string, count: number) => ({
      sourceKind: 'official-pages' as const,
      sourceLabel: label,
      sourceId: 'github-pages',
      sourceUrl: 'https://example.github.io/biliworkshop-registry/registry.json',
      generatedAt: '2026-12-27T00:00:00Z',
      pluginCount: count,
      attempts: [{ kind: 'official-pages' as const, id: 'github-pages', url: 'https://example.github.io/biliworkshop-registry/registry.json', ok: true, plugins: count }]
    })
    return {
      fetchedAt: new Date().toISOString(),
      hostVersion: APP_VERSION,
      supportedApiVersions: [1],
      customMirrors: [],
      sections: { registry: meta('GitHub 官方源（Pages）', 2), community: meta('GitHub 官方源（Pages）', 3) },
      plugins: [
        {
          id: 'biliworkshop.jump',
          name: '空降助手',
          description: '跳过赞助广告、片头片尾、三连提醒，支持多方数据源、提交投票、高亮与桌面工作台。',
          author: 'BiliWorkshop',
          repository: 'https://github.com/DouDouLi-YouTang/BiliWorkshop',
          npmPackage: '@biliworkshop/plugin-jump',
          version: '0.5.0',
          apiVersion: 1,
          permissions: ['dom', 'player', 'storage', 'ui', 'antd', 'clipboard', 'network:*'],
          keywords: ['跳过', 'sponsorblock'],
          sha256: 'a'.repeat(64),
          updatedAt: '2026-12-26T12:00:00Z',
          zone: 'community' as const,
          blacklisted: false,
          compatible: true,
          installedVersion: '0.1.0',
          installedSource: 'installed' as const,
          storeInstalled: false,
          updateAvailable: false,
          devConflict: false
        },
        {
          id: 'biliworkshop.hello',
          name: 'Hello',
          description: 'BiliWorkshop 最小示例插件，用于验证隔离世界 API。',
          author: 'BiliWorkshop',
          repository: 'https://github.com/DouDouLi-YouTang/BiliWorkshop',
          npmPackage: '@biliworkshop/plugin-hello',
          version: '0.2.0',
          apiVersion: 1,
          permissions: ['dom', 'player', 'storage', 'ui'],
          keywords: ['示例'],
          sha256: 'b'.repeat(64),
          updatedAt: '2026-12-25T12:00:00Z',
          zone: 'community' as const,
          blacklisted: false,
          compatible: true,
          storeInstalled: false,
          updateAvailable: false,
          devConflict: false
        },
        {
          id: 'alice.auto-scroll',
          name: '自动滚动',
          description: '自动滚动评论区与推荐列表。',
          author: 'alice',
          repository: 'https://github.com/alice/bw-auto-scroll',
          npmPackage: 'bw-auto-scroll',
          version: '1.2.0',
          apiVersion: 1,
          permissions: ['ui', 'storage'],
          keywords: ['滚动'],
          sha256: 'c'.repeat(64),
          updatedAt: '2026-12-26T08:00:00Z',
          zone: 'unreviewed' as const,
          blacklisted: false,
          compatible: true,
          storeInstalled: false,
          updateAvailable: false,
          devConflict: false
        },
        {
          id: 'bob.future-plugin',
          name: '未来插件',
          description: '需要更高版本插件 API 的示例。',
          author: 'bob',
          repository: 'https://github.com/bob/bw-future',
          npmPackage: 'bw-future',
          version: '2.0.0',
          apiVersion: 2,
          permissions: ['dom', 'network:*'],
          keywords: ['示例'],
          sha256: 'd'.repeat(64),
          updatedAt: '2026-12-24T08:00:00Z',
          zone: 'unreviewed' as const,
          blacklisted: false,
          compatible: false,
          incompatibleReason: '插件要求 apiVersion 2，当前 Host 仅支持 apiVersion 1',
          storeInstalled: false,
          updateAvailable: false,
          devConflict: false
        },
        {
          id: 'mallory.evil',
          name: '恶意插件',
          description: '已被列入本地黑名单的示例。',
          author: 'mallory',
          repository: 'https://github.com/mallory/bw-evil',
          npmPackage: 'bw-evil',
          version: '1.0.0',
          apiVersion: 1,
          permissions: ['dom', 'network:*'],
          keywords: [],
          sha256: 'e'.repeat(64),
          updatedAt: '2026-12-23T08:00:00Z',
          zone: 'unreviewed' as const,
          blacklisted: true,
          blacklistReason: '插件 mallory.evil 已被列入本地黑名单：窃取登录态',
          compatible: true,
          storeInstalled: false,
          updateAvailable: false,
          devConflict: false
        }
      ]
    }
  },
  async storePrepareInstall(request) {
    await new Promise((resolve) => setTimeout(resolve, 400))
    const plugin = (await mockBridge.storeCatalog?.({}))?.plugins.find((item) => item.id === request.id)
    return {
      token: `mock-${Date.now()}`,
      mode: request.mode,
      zone: request.zone,
      zoneLabel: request.zone === 'community' ? 'biliworkshop社区' : '未审核',
      id: request.id,
      name: plugin?.name || request.id,
      version: request.version,
      apiVersion: 1,
      description: plugin?.description || '',
      author: plugin?.author || '',
      license: 'MIT',
      permissions: { dom: true, player: false, storage: true, ui: true, clipboard: false, network: [] },
      permissionKeys: ['dom', 'storage', 'ui'],
      npmPackage: request.npmPackage,
      repository: request.repository,
      sha256: request.sha256,
      sourceUrl: `https://registry.npmmirror.com/${request.npmPackage}/-/${request.version}.tgz`,
      previousVersion: plugin?.installedVersion,
      previousSha256: 'f'.repeat(64)
    }
  },
  async storeCommitInstall() {
    return plugins.map((plugin) => ({ ...plugin }))
  },
  async storeRollback() {
    return plugins.map((plugin) => ({ ...plugin }))
  },
  async storeOpenReport() {
    return 'https://github.com/DouDouLi-YouTang/BiliWorkshop/issues/new'
  },
  async storeOpenExternal() {
    return true
  },
  async getMirrors() {
    return { ...mockMirrors }
  },
  async saveMirrors(next) {
    mockMirrors = {
      registryMirrors: next.registryMirrors || mockMirrors.registryMirrors,
      githubMirrors: next.githubMirrors || mockMirrors.githubMirrors
    }
    return { ...mockMirrors }
  },
  async getUpdateInstallState() {
    return { pendingRestart: null, rollback: null }
  },
  async dismissUpdateRollback() {
    return true
  },
  async installUpdate() {
    for (const percent of [15, 55, 90, 100]) {
      for (const listener of mockProgressListeners) {
        listener({
          stage: percent < 100 ? 'downloading' : 'ready-restart',
          version: '0.3.0',
          mode: 'runtime',
          sourceLabel: '镜像站（gh-proxy.com）',
          loaded: percent * 18000,
          total: 1800000,
          percent,
          message: percent < 100 ? '正在通过镜像站下载…' : '更新已就绪，重启客户端生效'
        })
      }
      await new Promise((resolve) => setTimeout(resolve, 180))
    }
    return { ok: true, stage: 'ready-restart', mode: 'runtime', version: '0.3.0', aMode: false }
  },
  async cancelUpdate() {
    return true
  },
  async restartClient() {
    return { ok: true }
  },
  onUpdateProgress(listener) {
    mockProgressListeners.add(listener)
    return () => mockProgressListeners.delete(listener)
  },
  async checkUpdate(request) {
    await new Promise((resolve) => setTimeout(resolve, 180))
    const checkedAt = new Date().toISOString()
    if (params.get('update') === '1') {
      return {
        status: 'update-available',
        currentVersion: APP_VERSION,
        checkedAt,
        installMode: 'runtime',
        installSize: 1_800_000,
        latest: {
          version: '0.3.0',
          tag: 'v0.3.0',
          publishedAt: '2027-01-01T08:00:00Z',
          notes:
            '## 更新内容\n\n- 新增：支持在 B 站内直接通过 GitHub 镜像站更新运行时\n- 修复：若干已知问题',
          downloadUrl:
            'https://github.com/DouDouLi-YouTang/BiliWorkshop/releases/download/v0.3.0/BiliWorkshop_0.3.0_x64-setup.exe',
          sha256: 'a'.repeat(64),
          size: 2_450_000,
          runtime: {
            url: 'https://github.com/DouDouLi-YouTang/BiliWorkshop/releases/download/v0.3.0/biliworkshop-runtime-0.3.0.zip',
            sha256: 'b'.repeat(64),
            size: 1_800_000,
            minBootstrapVersion: '0.2.0'
          }
        },
        cached: request?.force !== true
      }
    }
    return {
      status: 'up-to-date',
      currentVersion: APP_VERSION,
      checkedAt,
      latest: null,
      cached: request?.force !== true
    }
  }
}

const requestedTab = params.get('tab')
if (requestedTab) {
  try {
    window.localStorage.setItem('biliworkshop.manager.tab', requestedTab)
  } catch {
    // Ignore.
  }
}

const shadow = host.shadowRoot || host.attachShadow({ mode: 'open' })
const style = document.createElement('style')
style.textContent = cssText
shadow.appendChild(style)
mountManager(shadow, mockBridge)
