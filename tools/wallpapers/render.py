import asyncio,base64
from playwright.async_api import async_playwright
R='docs/'
js=open('tools/wallpapers/wallpaper-gl.js').read().replace('dpr = Math.min(1, window.devicePixelRatio || 1)','dpr = window.devicePixelRatio').replace('alpha: false, premultipliedAlpha: false','alpha: false, preserveDrawingBuffer: true, premultipliedAlpha: false')
assert 'preserveDrawing' in js
js=js.replace('var S = 768;','var S = 1024;')
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']); 
        pg=await b.new_page(viewport={'width':430,'height':932},device_scale_factor=3)
        async def h(r):
            u=r.request.url.replace('https://t.test/','')
            if u=='': return await r.fulfill(body='<body style="margin:0;background:#000"><canvas id=c style="position:fixed;inset:0;width:100%;height:100%"></canvas>',content_type='text/html')
            await r.fulfill(path=R+u)
        await pg.route('**/*',h); await pg.goto('https://t.test/'); await pg.add_script_tag(content=js)
        await pg.evaluate("window.W=BAWall.start(document.getElementById('c'),{kind:'logo'})")
        for k in ('logo','parquet','titanium'):
            await pg.evaluate("k=>W.set(k)",k)
            for n,t in ((('a',(-.17,-.16)),('b',(.2,.14))) if k=='titanium' else (('a',(-.42,-.3)),('b',(.46,.26)))):
                await pg.evaluate("t=>W.tilt(t[0],t[1])",list(t)); await pg.wait_for_timeout(2500)
                await pg.screenshot(path=f'{k}-{n}.png')
        await b.close()
asyncio.run(main())
