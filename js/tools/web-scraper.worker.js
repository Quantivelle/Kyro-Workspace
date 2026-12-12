self.addEventListener('message', async event => {
  const { url, useProxy = true } = event.data || {};
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Only http and https URLs are supported.');
    const fetchPage = async target => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      try {
        const response = await fetch(target, { signal: controller.signal, mode: 'cors' });
        if (!response.ok) throw new Error(`Fetch failed with status ${response.status}.`);
        const reader = response.body?.getReader();
        if (!reader) return (await response.text()).slice(0, 2 * 1024 * 1024);
        const chunks = []; let bytes = 0;
        while (bytes < 2 * 1024 * 1024) {
          const { value, done } = await reader.read(); if (done) break;
          const part = value.subarray(0, 2 * 1024 * 1024 - bytes); chunks.push(part); bytes += part.byteLength;
          if (part.byteLength < value.byteLength) { await reader.cancel(); break; }
        }
        const buffer = new Uint8Array(bytes); let offset = 0;
        for (const chunk of chunks) { buffer.set(chunk, offset); offset += chunk.byteLength; }
        return new TextDecoder().decode(buffer);
      } finally { clearTimeout(timer); }
    };
    let html;
    try { html = await fetchPage(parsed.href); }
    catch (error) {
      if (!useProxy) throw new Error(`Direct fetch blocked or failed: ${error.message}`);
      html = await fetchPage(`https://api.allorigins.win/raw?url=${encodeURIComponent(parsed.href)}`);
    }
    const title = (html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i)?.[1] || '').replace(/<[^>]*>/g, '').trim();
    const text = html.replace(/<(script|style|noscript|svg|nav|footer|header)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6])\b[^>]*>/gi, '\n')
      .replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
      .replace(/\s+/g, ' ').trim();
    self.postMessage({ ok: true, result: { url: parsed.href, title, text } });
  } catch (error) { self.postMessage({ ok: false, error: error?.message || 'Page fetch failed.' }); }
});
