/**
 * 导航模块统一出口：跨端适配（H5 / 微信内置浏览器 / 微信小程序 / 其他小程序 / App）
 * + 骑手定位五级兜底 + 位置上报。
 *
 * 约定（改导航只动这个目录）：
 * - 纯函数（计划、坐标、链路）必须可单测，不 import 页面/组件；
 * - 平台 API 只允许出现在 exec.ts / locate.ts / report.ts，且都做 typeof 守卫；
 * - 页面只用本入口，不再直接写 window.location / uni.getLocation / wx.openLocation。
 */

export * from './coords';
export * from './env';
export * from './plan';
export * from './platform';
export * from './exec';
export * from './locate';
export * from './report';
export * from './route';
