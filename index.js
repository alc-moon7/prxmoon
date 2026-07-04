export default {
  async fetch(request) {
    const url = new URL(request.url);

    // 🔍 ডায়াগনস্টিক এন্ডপয়েন্ট: আপনার Worker কোন আইপি ও লোকেশন থেকে রিকোয়েস্ট পাঠাচ্ছে দেখুন
    if (url.pathname === '/ip') {
      return new Response(JSON.stringify({
        ip: request.headers.get('CF-Connecting-IP'),
        colo: request.cf?.colo,
        country: request.cf?.country,
        city: request.cf?.city
      }, null, 2), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    const targetUrl = url.searchParams.get('url');

    if (!targetUrl) {
      return new Response(
        '❌ Error: "url" প্যারামিটার দিন। যেমন: ?url=https://example.com/video.m3u8',
        { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
      );
    }

    try {
      const targetOrigin = new URL(targetUrl).origin;

      // 🛡️ ১০০% রিয়েল ব্রাউজারের মতো হেডার তৈরি করুন
      const headers = new Headers();
      
      // ইউজার-এজেন্ট (Windows Chrome)
      headers.set('User-Agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36');
      
      // 🔥 রেফারার ও অরিজিন (সবচেয়ে গুরুত্বপূর্ণ)
      headers.set('Referer', targetOrigin);
      headers.set('Origin', targetOrigin);
      
      // আধুনিক ব্রাউজারের হেডার
      headers.set('Accept', '*/*');
      headers.set('Accept-Language', 'en-US,en;q=0.9');
      headers.set('Accept-Encoding', 'gzip, deflate, br');
      headers.set('Sec-Fetch-Site', 'cross-site');
      headers.set('Sec-Fetch-Mode', 'cors');
      headers.set('Sec-Fetch-Dest', 'empty');
      headers.set('Priority', 'u=1, i');
      
      // 🎭 আইপি স্পুফিং (যদিও এটি TCP লেভেলে কাজ করে না, কিছু সার্ভার চেক করে)
      headers.set('X-Forwarded-For', '8.8.8.8');
      headers.set('X-Real-IP', '8.8.8.8');

      // কুকি হ্যান্ডলিং (যদি দরকার হয়)
      const cookieParam = url.searchParams.get('cookie');
      if (cookieParam) {
        headers.set('Cookie', cookieParam);
      }

      // 🚀 রিকোয়েস্ট পাঠান
      const response = await fetch(targetUrl, {
        method: 'GET',
        headers: headers,
        redirect: 'follow'
      });

      // ❌ যদি এরর আসে, তাহলে বিস্তারিত জানান
      if (!response.ok) {
        const errorBody = await response.text().catch(() => 'No body');
        return new Response(
          `❌ Origin Error: ${response.status} ${response.statusText}\n\n` +
          `🔍 Response Headers:\n${JSON.stringify([...response.headers], null, 2)}\n\n` +
          `📄 Response Body (snippet):\n${errorBody.slice(0, 500)}`,
          { 
            status: response.status,
            headers: { 'Content-Type': 'text/plain; charset=utf-8' }
          }
        );
      }

      const contentType = response.headers.get('Content-Type') || '';
      const isM3U8 = contentType.includes('mpegurl') || contentType.includes('vnd.apple.mpegurl');

      // 📄 M3U8 ফাইল প্রসেসিং (TS/KEY রিরাইট)
      if (isM3U8) {
        const text = await response.text();
        const baseUrl = targetUrl.substring(0, targetUrl.lastIndexOf('/') + 1);
        const proxyBase = `${url.origin}${url.pathname}?url=`;

        const rewritten = text.split('\n').map(line => {
          const trimmed = line.trim();
          if (trimmed.startsWith('#') || trimmed === '') return line;

          // #EXT-X-KEY / MAP
          if (trimmed.includes('URI="')) {
            return line.replace(/URI="([^"]+)"/g, (match, uri) => {
              let absoluteUri = uri;
              if (!uri.match(/^https?:\/\//)) {
                absoluteUri = new URL(uri, baseUrl).href;
              }
              return `URI="${proxyBase}${encodeURIComponent(absoluteUri)}"`;
            });
          }

          // TS সেগমেন্ট
          if (trimmed.match(/^https?:\/\//)) {
            return `${proxyBase}${encodeURIComponent(trimmed)}`;
          } else {
            try {
              const absolute = new URL(trimmed, baseUrl).href;
              return `${proxyBase}${encodeURIComponent(absolute)}`;
            } catch (e) {
              return line;
            }
          }
        }).join('\n');

        return new Response(rewritten, {
          headers: {
            'Content-Type': 'application/vnd.apple.mpegurl',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'public, max-age=60'
          }
        });
      }

      // 🎥 TS / KEY ফাইল সরাসরি পাস
      return new Response(response.body, {
        status: response.status,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Content-Type': contentType || 'application/octet-stream',
          'Cache-Control': 'public, max-age=3600'
        }
      });

    } catch (error) {
      return new Response(`❌ Proxy Internal Error: ${error.message}`, {
        status: 500,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      });
    }
  }
};
