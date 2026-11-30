// Types for `.yu` imports through `yuhwa/vite`.
// Reference once: /// <reference types="yuhwa/client" />
declare module '*.yu' {
  const svg: string;
  export default svg;
  export const darkSvg: string;
  export const source: string;
  export const title: string;
}

declare module '*.yuhwa' {
  const svg: string;
  export default svg;
  export const darkSvg: string;
  export const source: string;
  export const title: string;
}
