import { onPageLoad } from './lifecycle';
import { setLang } from '../i18n/runtime';

// 仅在网络运维示例页加载控制器；three.js 由控制器在场景进入视口后再加载。
onPageLoad((signal) => {
  const root = document.querySelector<HTMLElement>('[data-netops]');
  if (!root) return;
  setLang(document.documentElement.lang === 'en' ? 'en' : 'zh');
  void import('./netops/controller').then(({ initNetops }) => {
    if (!signal.aborted) initNetops(root, signal);
  });
});
