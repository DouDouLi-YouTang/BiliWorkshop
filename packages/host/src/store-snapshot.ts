// App built-in snapshot used when every registry source fails.
// Kept in sync with the published registry; the release workflow rewrites
// BUILTIN_SNAPSHOT_REGISTRY from registry.json when a community plugin is
// published. Both sections start empty until the first publish.

import type { ParsedStoreIndex } from './store-index'

export const BUILTIN_SNAPSHOT_REGISTRY: ParsedStoreIndex = {
  plugins: [{
    id: 'biliworkshop.jump',
    name: '空降助手',
    description: '跳过赞助广告、片头片尾、三连提醒，支持多方数据源、提交投票、高亮与桌面工作台',
    author: 'BiliWorkshop; based on BilibiliSponsorBlock contributors',
    repository: 'https://github.com/DouDouLi-YouTang/BiliWorkshop',
    npmPackage: '@biliworkshop/plugin-jump',
    version: '0.4.1',
    apiVersion: 1,
    permissions: ['dom', 'player', 'storage', 'ui', 'antd', 'clipboard', 'network:bsb.prts.cc', 'network:bsb.mugendaimewtype.com', 'network:api.bilibili.com', 'network:aisubtitle.hdslb.com', 'network:nkbe.top', 'network:sponsor.ajay.app', 'network:*'],
    keywords: ['biliworkshop', 'biliworkshop-plugin', 'bilibili', 'sponsorblock', 'jump'],
    sha256: '117f1e48420a0a5eae37e23e99de4777feccdc17d30caebd9e268480118393d5',
    updatedAt: '2026-12-29T17:05:58.826Z',
    zone: 'community'
  }],
  generatedAt: null
}

export const BUILTIN_SNAPSHOT_COMMUNITY: ParsedStoreIndex = {
  plugins: [],
  generatedAt: null
}