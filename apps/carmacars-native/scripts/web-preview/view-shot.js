// react-native-view-shot for the web preview: the drawing inside (an svg) as a PNG, so the signing screens can be used to the end.
import { createElement, forwardRef, useImperativeHandle, useRef } from 'react';
import { View } from 'react-native';

export const captureScreen = async () => { throw new Error('no picture of the screen on the web preview'); };
export default forwardRef(function ViewShot({ options, children, ...rest }, ref) {
  const box = useRef(null);
  useImperativeHandle(ref, () => ({ capture: async () => {
    const at = box.current; const svg = at.querySelector('svg'); const { width, height } = at.getBoundingClientRect();
    const one = svg.cloneNode(true); one.setAttribute('xmlns', 'http://www.w3.org/2000/svg'); one.setAttribute('width', width); one.setAttribute('height', height);
    const img = new Image(); img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(one))}`; await img.decode();
    const c = document.createElement('canvas'); c.width = width; c.height = height; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, width, height); g.drawImage(img, 0, 0, width, height);
    const url = c.toDataURL('image/png'); return options?.result === 'base64' ? url.split(',')[1] : url;
  } }));
  return createElement(View, { ...rest, ref: box }, children);
});
