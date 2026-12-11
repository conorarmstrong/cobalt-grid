/** The SVG as stand-alone text: CSS variables are replaced by their values, and a background is added. */
export function standaloneSvg(svg: SVGSVGElement): { text: string; width: number; height: number } {
  const style = getComputedStyle(svg);
  const box = svg.viewBox.baseVal;
  const width = box.width || svg.clientWidth || 680;
  const height = box.height || svg.clientHeight || 220;
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.removeAttribute('style');
  const background = style.getPropertyValue('--cg-surface').trim() || '#ffffff';
  const body = clone.outerHTML.replace(/var\((--[\w-]+)\)/g, (_, name: string) => style.getPropertyValue(name).trim() || 'currentColor');
  // The plot colours the text with currentColor where a variable is missing
  const text = body.replace('>', ` color="${style.color}"><rect width="100%" height="100%" fill="${background}"/>`);
  return { text, width, height };
}

/** Draws the chart to a PNG and hands it to the browser as a download. Resolves false if it could not. */
export function downloadChartPng(svg: SVGSVGElement, filename: string): Promise<boolean> {
  const { text, width, height } = standaloneSvg(svg);
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml;charset=utf-8' }));
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const canvas = document.createElement('canvas');
      canvas.width = width * scale;
      canvas.height = height * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        URL.revokeObjectURL(url);
        return done(false);
      }
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, width, height);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => {
        if (!blob) return done(false);
        const href = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = href;
        a.download = `${filename}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(href), 1000);
        done(true);
      }, 'image/png');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      done(false);
    };
    img.src = url;
  });
}
