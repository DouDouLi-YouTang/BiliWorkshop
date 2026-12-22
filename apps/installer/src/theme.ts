import type { ThemeConfig } from 'antdv-next'

export const installerTheme: ThemeConfig = {
  token: {
    colorPrimary: '#ff5b86',
    colorInfo: '#0a9bff',
    colorSuccess: '#14996b',
    colorWarning: '#d5840b',
    colorError: '#d93f4c',
    colorLink: '#0a9bff',
    colorBgLayout: '#eef2f7',
    colorBgContainer: '#f8fafc',
    colorBgElevated: '#ffffff',
    colorText: '#0d1b2a',
    colorTextSecondary: '#5c6c80',
    colorTextTertiary: '#8492a4',
    colorBorder: '#d3dce8',
    colorBorderSecondary: '#e4eaf2',
    colorFillAlter: '#eef2f7',
    colorFillSecondary: '#e8eef6',
    fontFamily:
      '"Segoe UI Variable Display", "Segoe UI", "Microsoft YaHei UI", "Microsoft YaHei", system-ui, sans-serif',
    fontSize: 14,
    borderRadius: 10,
    borderRadiusLG: 12,
    controlHeight: 36,
    controlHeightLG: 44,
    boxShadowSecondary: '0 24px 70px -20px rgba(13, 27, 42, 0.55)'
  },
  components: {
    Button: {
      fontWeight: 600,
      primaryShadow: '0 14px 28px -14px rgba(255, 91, 134, 0.85)',
      defaultShadow: 'none',
      dangerShadow: 'none'
    },
    Input: {
      activeBorderColor: '#0a9bff',
      hoverBorderColor: '#8fc9f5',
      activeShadow: '0 0 0 3px rgba(10, 155, 255, 0.14)'
    },
    Modal: {
      contentBg: '#f8fafc',
      headerBg: 'transparent',
      footerBg: 'transparent',
      titleColor: '#0d1b2a',
      titleFontSize: 20,
      borderRadiusLG: 16
    }
  }
}
