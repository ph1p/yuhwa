import DefaultTheme from 'vitepress/theme';
import { h } from 'vue';
import HeroDiagram from './HeroDiagram.vue';
import './custom.css';
// pan and zoom for ```yuhwa zoom blocks; does nothing during server rendering
import 'yuhwa/zoom';

export default {
  extends: DefaultTheme,
  // the structure of yuhwa, drawn in yuhwa, right under the hero text
  Layout: () => h(DefaultTheme.Layout, null, { 'home-hero-after': () => h(HeroDiagram) }),
};
