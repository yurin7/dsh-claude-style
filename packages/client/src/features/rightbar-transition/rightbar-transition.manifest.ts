import type { FeatureManifest } from '../../core/feature'

export default {
  id: 'rightbarTransition',
  order: 268,
  reads: ['viewTabs', 'headerBand', 'headerVisibility'],
  ungated: '右侧栏滑入滑出时以 View Transition 快照衔接中间栏重排，并保持侧边栏和工具栏稳定',
  contracts: [],
  stylesheets: [],
  cases: [],
  scenarios: ['rightbar'],
} satisfies FeatureManifest
