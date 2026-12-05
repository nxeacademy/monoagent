import { monoagentAPI } from '../../preload/index';

declare global {
  interface Window {
    monoagent: typeof monoagentAPI;
  }
}

declare module '*.css';
declare module '@xterm/xterm/css/xterm.css';


