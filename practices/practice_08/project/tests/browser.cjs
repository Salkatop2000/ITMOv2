const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { existsSync, mkdtempSync, rmSync } = require('node:fs');
const { homedir, tmpdir } = require('node:os');
const { join } = require('node:path');
const puppeteer = require('puppeteer');

async function launchBrowser() {
  const snapDir = join(homedir(), 'snap/firefox/common');
  const snap = existsSync('/snap/bin/firefox') && existsSync(snapDir);
  const firefoxPath = snap ? '/snap/bin/firefox' : '/usr/bin/firefox';
  const options = {
    firefox: {browser:'firefox', executablePath:firefoxPath, headless:true},
    chrome: {browser:'chrome', headless:true},
    shell: {browser:'chrome', headless:'shell'}
  };
  const names = process.env.TEST_BROWSER ? [process.env.TEST_BROWSER] :
    [...(existsSync(firefoxPath) ? ['firefox'] : []), 'chrome', 'shell'];
  for (const name of names) {
    if (!Object.hasOwn(options, name)) throw Error('TEST_BROWSER: firefox, chrome, shell');
    console.log('Запуск браузера', name);
    // Firefox Snap has its own /tmp. Give it a new, shared test profile.
    const profile = name === 'firefox' && snap ? mkdtempSync(join(snapDir,'orbita-')) : undefined;
    try {
      const browser = await puppeteer.launch({
        ...options[name], userDataDir:profile, timeout:20000, dumpio:true
      });
      return {browser, profile};
    } catch (err) {
      if (profile) rmSync(profile,{recursive:true,force:true});
      console.error(name, err.message);
    }
  }
  throw Error('Не удалось запустить браузер. См. сообщения выше.');
}

async function run() {
  const temp = mkdtempSync(join(tmpdir(), 'orbita-'));
  const server = spawn(process.env.PYTHON || 'python3',
    ['server.py', '--port', '0', '--data', join(temp, 'tasks.json')],
    {stdio: ['ignore', 'pipe', 'inherit']});
  let browser, profile;
  try {
    const url = await Promise.race([
      once(server.stdout, 'data').then(([chunk]) => chunk.toString().trim()),
      once(server, 'exit').then(() => { throw Error('Python server stopped'); })
    ]);
    ({browser, profile} = await launchBrowser());
    console.log(await browser.version());
    const page = await browser.newPage();
    const desktop = {width:1280,height:920,isMobile:false};
    await page.setViewport(desktop);

    page.setDefaultTimeout(5000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    let mock, posts;
    // Firefox BiDi does not implement HTTPRequest.postData().
    // Intercept fetch before app.js loads, only on explicitly mocked pages.
    await page.exposeFunction('testResponse', (method, body) => {
      if (method === 'POST') posts.push(JSON.parse(body));
      return mock(method);
    });
    await page.evaluateOnNewDocument(() => {
      if (location.search !== '?mock') return;
      const original = window.fetch;
      window.fetch = async (path, options = {}) => {
        if (!String(path).startsWith('/api/')) return original(path, options);
        const [status, body] = await window.testResponse(options.method || 'GET', options.body || '');
        return Response.json(body, {status});
      };
    });
    const title = 'Подготовить демо проекта';
    const task = {id:1, title, status:'open'};
    const see = (selector, text='') => page.waitForFunction((s,t) => {
      const element = document.querySelector(s);
      return element?.getClientRects().length && element.textContent.includes(t);
    }, {}, selector, text);
    const shot = name => page.screenshot({path:'evidence/'+name+'.png',fullPage:true});
    // Bootstrap animates width. Wait for the rendered result, not a fixed delay.
    const checkProgress = fraction => page.waitForFunction(expected => {
      const bar = document.querySelector('#bar');
      const trackWidth = bar.parentElement.getBoundingClientRect().width;
      return trackWidth > 0 &&
        Math.abs(bar.getBoundingClientRect().width - trackWidth * expected) < 0.5;
    }, {}, fraction);
    const empty = () => [200, []];
    const open = async handler => {
      mock = handler;
      posts = [];
      await page.goto(handler ? url + '?mock' : url);
      await page.waitForSelector('#add:enabled');
    };
    const enter = () => page.keyboard.press('Enter');
    const type = async value => {
      await page.focus('#title');
      await page.keyboard.type(value);
    };
    let passed = 0;
    async function test(name, fn) {
      console.log('RUN', name);
      await fn();
      assert.deepEqual(errors, []);
      console.log('PASS', ++passed, name);
    }
    await test('Пустой ответ и клавиатурный фокус', async () => {
      await open(empty);
      await see('#empty','Задач пока нет');
      await page.keyboard.press('Tab');
      assert(await page.evaluate(() => document.activeElement.matches('#title:focus-visible')
        && getComputedStyle(document.activeElement).outlineStyle !== 'none'));
    });
    await test('Обязательное название, пробелы, превышение лимита', async () => {
      await open(empty);
      await page.click('#add');
      await see('#message','Введите название');
      await type('   ');
      await enter();
      await see('#message','Введите название');
      await type('я'.repeat(121));
      await page.click('#add');
      await see('#message','120');
      assert.equal(posts.length,0);
      await shot('02-validation');
    });
    await test('Двойной клик и повторный Enter во время задержки', async () => {
      let release;
      const delay = new Promise(resolve => { release = resolve; });
      await open(method => method === 'GET' ? empty() : delay);
      await type(title);
      await page.click('#add',{count:2});
      await see('#add','Сохраняем');
      await page.waitForSelector('#add:disabled');
      await page.focus('#title');
      await enter();
      await enter();
      await page.evaluate(() => document.querySelector('form').requestSubmit());
      await shot('03-loading');
      release([201,task]);
      await see('#list',title);
      assert.deepEqual(posts,[{title}]);
      assert.equal((await page.$$('#list li')).length,1);
    });
    const checkSaveError = () => see('#message','Не удалось сохранить');
    await test('Контроль теста · скрытая ошибка должна вызвать TimeoutError', async () => {
      await open(method => method === 'GET' ? empty() : [503,{error:'Unavailable'}]);
      await page.addStyleTag({content:'#message { display:none !important }'});
      await type(title);
      await page.click('#add');
      await page.waitForFunction(() => document.querySelector('#message').textContent.includes('Не удалось сохранить'));
      page.setDefaultTimeout(500);
      await assert.rejects(checkSaveError, {name:'TimeoutError'});
      page.setDefaultTimeout(5000);
    });
    await test('Ошибка записи, сохранение ввода и повторная попытка', async () => {
      await open(method => method === 'GET' ? empty() :
        posts.length === 1 ? [503,{error:'Unavailable'}] : [201,task]);
      await type(title);
      await page.click('#add');
      await checkSaveError();
      assert.equal(await page.$eval('#title', el => el.value),title);
      await shot('04-error');
      await page.click('#add');
      await see('#notice','Задача добавлена');
      await see('#list',title);
      assert.equal(posts.length,2);
    });
    await test('Ошибка чтения и повторная загрузка', async () => {
      mock = () => [503,{error:'Unavailable'}];
      await page.goto(url + '?mock');
      await see('#message','Не удалось загрузить');
      mock = () => [200,[task]];
      await page.click('#retry');
      await see('#list',title);
    });
    await test('Поиск, фильтрация, добавление из пустой выборки', async () => {
      await open(method => method === 'GET' ? [200,[{...task,status:'done'}]] :
        [201,{id:2,title:'Отправить отчёт',status:'open'}]);
      await page.type('#search','ДЕМО');
      await see('#list',title);
      await page.click('[data-filter=open]');
      await see('#empty','Ничего не найдено');
      await type(' Отправить отчёт ');
      await enter();
      await see('#list li:first-child','Отправить отчёт');
      assert.deepEqual(posts,[{title:'Отправить отчёт'}]);
      assert.equal(await page.$eval('#search',el => el.value),'');
    });
    await test('Реальный API и JSON · создание, перезагрузка, завершение и возврат', async () => {
      await open(null);
      await see('#empty','Задач пока нет');
      await shot('01-empty');
      await page.keyboard.press('Tab');
      await page.keyboard.type(title);
      await shot('05-input');
      await enter();
      await see('#notice','Задача добавлена');
      await see('#list .open',title);
      await shot('06-created');
      await page.reload();
      await see('#list .open',title);
      await page.focus('#task-1');
      // WebDriver BiDi expects the literal space character.
      await page.keyboard.press(' ');
      await see('#list .done',title);
      await see('#stats','Выполнено 1 из 1');
      await checkProgress(1);
      await shot('07-done');
      await enter();
      await see('#list .open',title);
      await page.reload();
      await see('#list .open',title);
    });
    await test('Мобильный экран 360 px и длинное название', async () => {
      await page.setViewport({width:360,height:800,isMobile:true});
      await open(null);
      await type('Сверить макет с интерфейсом');
      await page.click('#add');
      await see('#task-2');
      await page.click('#task-1');
      await see('#list .done',title);
      await see('#stats','Выполнено 1 из 2');
      await checkProgress(0.5);
      await shot('08-mobile');
      await type('Ф'.repeat(120));
      await page.click('#add');
      await see('#task-3');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth
        && [...document.querySelectorAll('input,button:not([hidden])')].every(el =>
          el.getBoundingClientRect().right <= innerWidth && el.getBoundingClientRect().left >= 0)));
    });
    await test('Экспорт макета · все шесть состояний', async () => {
      await page.setViewport(desktop);
      await page.goto(url+'prototype.html');
      for (let i=0;i<6;i++) {
        await page.click('nav button:nth-of-type('+(i+1)+')');
        await page.waitForFunction(index => {
          const preview = document.querySelector('#preview');
          const input = preview.querySelector('#title');
          const image = preview.querySelector('img');
          if (!image.complete || !image.naturalWidth) return false;
          switch (index) {
            case 0: return !input.value && preview.querySelector('#empty') !== null;
            case 1: return !!input.value && !preview.querySelector('.btn-primary').disabled;
            case 2: return preview.querySelector('.btn-primary').disabled;
            case 3: return preview.querySelector('.open') !== null;
            case 4: return preview.querySelector('.alert-danger') !== null;
            case 5: return preview.querySelector('.done') !== null;
          }
        }, {}, i);
        await shot('prototype-'+(i+1));
      }
    });
    console.log('Итого успешно:',passed);
  } finally {
    server.kill();
    if (browser) await browser.close();
    if (profile) rmSync(profile,{recursive:true,force:true});
    rmSync(temp,{recursive:true,force:true});
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
