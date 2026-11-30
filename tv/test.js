// A self-contained check of what a TV's browser can do. Written in old JavaScript (ES5) on
// purpose, so it also runs on TVs that are many years old. It sends nothing anywhere: the
// results stay in this browser.
(function () {
  'use strict';

  // The saved copy of the page only works under "/tv/".
  if (location.pathname === '/tv') {
    location.replace('/tv/');
    return;
  }

  var VIDEO = 'trial.mp4';
  var VIDEO_BYTES = 147013;
  var MEDIA_CACHE = 'tv-test-media-1';
  var SAVED_URL = 'saved/trial.mp4';
  var STORE_KEY = 'tv-test-1';
  var CARD_MS = 15000;
  var START_LIMIT_MS = 15000;
  var FROZEN_MS = 8000;
  var AUTO_START_SEC = 15;

  var stage = byId('stage');
  var card = byId('card');
  var openedAt = new Date().getTime();
  var started = false;
  var online = null; // unknown until checked
  var savedBlob = null;
  var storage = 'wait'; // wait | yes | memory | failed
  var offlinePage = 'wait'; // wait | yes | no | failed
  var fullScreen = 'no'; // no | yes | failed
  var round = 0;
  var results = load();

  function byId(id) { return document.getElementById(id); }
  function now() { return new Date().getTime(); }

  // ---------- saved results ----------

  function blank() {
    return { opens: 0, hidden: 0, directOk: 0, directBad: 0, savedOk: 0, savedBad: 0, offlineOk: 0, longest: 0, error: '' };
  }

  function load() {
    var fresh = blank();
    try {
      var old = JSON.parse(localStorage.getItem(STORE_KEY)) || {};
      for (var key in fresh) if (typeof old[key] === typeof fresh[key]) fresh[key] = old[key];
    } catch (error) { /* start from zero */ }
    return fresh;
  }

  function keep() {
    results.longest = Math.max(results.longest, now() - openedAt);
    try { localStorage.setItem(STORE_KEY, JSON.stringify(results)); } catch (error) { /* shown on the card only */ }
  }

  function problem(text) {
    results.error = String(text).slice(0, 200);
    keep();
  }

  // ---------- what this browser can do ----------

  function request(url, type, limit, done) {
    var xhr = new XMLHttpRequest();
    var ended = false;
    function end(error, value) {
      if (ended) return;
      ended = true;
      done(error, value);
    }
    xhr.open(type ? 'GET' : 'HEAD', url, true);
    if (type) xhr.responseType = type;
    xhr.timeout = limit;
    xhr.onload = function () {
      if (xhr.status === 200) end(null, xhr.response);
      else end('HTTP ' + xhr.status);
    };
    xhr.onerror = function () { end('network error'); };
    xhr.ontimeout = function () { end('too slow'); };
    xhr.send();
  }

  /** TVs often claim to be online when they are not, so really ask. */
  function checkOnline(done) {
    request(VIDEO + '?check=' + now(), '', 6000, function (error) {
      online = !error;
      done();
    });
  }

  function saveVideo(done) {
    function fromNetwork() {
      request(VIDEO, 'arraybuffer', 60000, function (error, bytes) {
        if (error || !bytes || bytes.byteLength !== VIDEO_BYTES) {
          storage = 'failed';
          problem('save: ' + (error || 'wrong size'));
          done();
          return;
        }
        savedBlob = new Blob([bytes], { type: 'video/mp4' });
        storage = 'memory';
        if (!window.caches) { done(); return; }
        caches.open(MEDIA_CACHE).then(function (cache) {
          return cache.put(SAVED_URL, new Response(savedBlob, { headers: { 'Content-Type': 'video/mp4' } }));
        }).then(function () {
          storage = 'yes';
          done();
        }, function (cause) {
          problem('save: ' + cause);
          done();
        });
      });
    }

    if (!window.caches) { fromNetwork(); return; }
    caches.open(MEDIA_CACHE).then(function (cache) {
      return cache.match(SAVED_URL);
    }).then(function (found) {
      return found ? found.blob() : null;
    }).then(function (blob) {
      if (!blob || blob.size !== VIDEO_BYTES) { fromNetwork(); return; }
      savedBlob = blob;
      storage = 'yes';
      done();
    }, fromNetwork);
  }

  function prepareOfflinePage() {
    if (!navigator.serviceWorker) { offlinePage = 'no'; return; }
    navigator.serviceWorker.register('sw.js').then(function () {
      return navigator.serviceWorker.ready;
    }).then(function () {
      offlinePage = 'yes';
      draw();
    }, function (cause) {
      offlinePage = 'failed';
      problem('offline page: ' + cause);
      draw();
    });
  }

  function askFullScreen() {
    var page = document.documentElement;
    var ask = page.requestFullscreen || page.webkitRequestFullscreen || page.webkitRequestFullScreen;
    if (!ask) { fullScreen = 'failed'; return; }
    try {
      var answer = ask.call(page);
      if (answer && answer.then) answer.then(null, function () { fullScreen = 'failed'; draw(); });
    } catch (error) {
      fullScreen = 'failed';
    }
  }

  function fullScreenChanged() {
    if (document.fullscreenElement || document.webkitFullscreenElement) fullScreen = 'yes';
    else if (fullScreen === 'yes') fullScreen = 'no';
    draw();
  }

  /** Ask the TV not to start its screen saver, where the browser allows asking. */
  function stayAwake() {
    if (!navigator.wakeLock || document.hidden) return;
    navigator.wakeLock.request('screen').then(null, function () { /* optional */ });
  }

  // ---------- video ----------

  function frames(video) {
    if (video.getVideoPlaybackQuality) return video.getVideoPlaybackQuality().totalVideoFrames;
    if (typeof video.webkitDecodedFrameCount === 'number') return video.webkitDecodedFrameCount;
    return -1; // this browser cannot say
  }

  function playVideo(url, done) {
    var video = document.createElement('video');
    var position = 0;
    var moved = now();
    var ended = false;
    var timer;

    function end(error) {
      if (ended) return;
      ended = true;
      clearInterval(timer);
      video.onended = null;
      video.onerror = null;
      // TVs have very few video decoders, so let go of this one before the next video.
      video.pause();
      video.removeAttribute('src');
      video.load();
      if (video.parentNode) video.parentNode.removeChild(video);
      done(error);
    }

    function measure() {
      if (video.currentTime > position + 0.05) {
        position = video.currentTime;
        moved = now();
      }
    }

    video.muted = true;
    video.setAttribute('muted', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('preload', 'auto');
    video.onended = function () {
      measure();
      if (position < 8) end('ended after ' + position.toFixed(1) + 's');
      else if (frames(video) === 0) end('no picture');
      else end(null);
    };
    video.onerror = function () {
      var cause = video.error || {};
      end('error ' + cause.code + ' ' + (cause.message || ''));
    };
    stage.appendChild(video);
    video.src = url;
    timer = setInterval(function () {
      measure();
      if (now() - moved > (position ? FROZEN_MS : START_LIMIT_MS)) end(position ? 'stopped moving' : 'did not start');
    }, 500);
    var answer = video.play();
    if (answer && answer.then) answer.then(null, function (cause) { end(cause.name + ': ' + cause.message); });
  }

  function playSaved(done) {
    if (!savedBlob) { done(); return; }
    var wasOffline = online === false;
    var url = URL.createObjectURL(savedBlob);
    playVideo(url, function (error) {
      URL.revokeObjectURL(url);
      if (error) {
        results.savedBad += 1;
        problem('saved video: ' + error);
      } else {
        results.savedOk += 1;
        if (wasOffline) results.offlineOk += 1;
      }
      keep();
      done();
    });
  }

  function playDirect(done) {
    if (online === false) { done(); return; }
    // The changing address makes sure this really comes over the network.
    playVideo(VIDEO + '?round=' + openedAt + '-' + round, function (error) {
      if (!error) {
        results.directOk += 1;
        keep();
        done();
        return;
      }
      checkOnline(function () {
        if (online) { // losing the network in the middle is not the player's fault
          results.directBad += 1;
          problem('direct video: ' + error);
        }
        done();
      });
    });
  }

  // ---------- results card ----------

  function minutes(ms) {
    var total = Math.floor(ms / 60000);
    if (total < 1) return 'أقل من دقيقة';
    if (total < 60) return total + ' دقيقة';
    return Math.floor(total / 60) + ' ساعة و' + (total % 60) + ' دقيقة';
  }

  function browserVersion() {
    var match = /Chrom(?:e|ium)\/(\d+)/.exec(navigator.userAgent);
    var lg = /web0s|webos/i.test(navigator.userAgent) ? 'إل جي، ' : '';
    return lg + (match ? 'إصدار المحرك ' + match[1] : 'إصدار غير معروف');
  }

  function verdict() {
    var bad = results.directBad + results.savedBad;
    if (!results.directOk && !results.savedOk) {
      return bad ? ['الفيديو لم يعمل على هذا المتصفح بعد', 'bad'] : ['التجربة بدأت، وستظهر النتيجة بعد أول فيديو', ''];
    }
    if (bad) return ['الفيديو يعمل، لكن حدثت أخطاء', 'bad'];
    return ['الفيديو يعمل دون أخطاء', 'good'];
  }

  function draw() {
    var words = {
      storage: { wait: 'جارٍ الفحص', yes: 'يعمل', memory: 'مؤقت حتى إغلاق الصفحة', failed: 'لم ينجح' },
      page: { wait: 'جارٍ التجهيز', yes: 'جاهز', no: 'غير مدعوم في هذا المتصفح', failed: 'لم ينجح' },
      full: { no: 'غير مفعّل', yes: 'مفعّل', failed: 'غير متاح من الصفحة' }
    };
    var list = [
      ['الفيديو من الإنترنت', 'نجح ' + results.directOk + '، فشل ' + results.directBad],
      ['الفيديو المحفوظ', 'نجح ' + results.savedOk + '، فشل ' + results.savedBad + '، منها بلا إنترنت ' + results.offlineOk],
      ['حفظ الفيديو على التلفزيون', words.storage[storage]],
      ['فتح الصفحة بلا إنترنت', words.page[offlinePage]],
      ['الإنترنت الآن', online === null ? 'جارٍ الفحص' : online ? 'متصل' : 'مقطوع'],
      ['ملء الشاشة', words.full[fullScreen]],
      ['مدة التشغيل الحالية', minutes(now() - openedAt) + '، وأطول مدة ' + minutes(Math.max(results.longest, now() - openedAt))],
      ['فتح الصفحة واختفاؤها', 'فُتحت ' + results.opens + '، واختفت ' + results.hidden],
      ['المتصفح', browserVersion()],
      ['دقة الشاشة', screen.width + ' × ' + screen.height]
    ];
    if (results.error) list.push(['آخر خطأ', results.error]);

    var result = verdict();
    byId('summary').textContent = result[0];
    byId('summary').className = result[1];
    var rows = byId('rows');
    while (rows.firstChild) rows.removeChild(rows.firstChild);
    for (var i = 0; i < list.length; i += 1) {
      var row = document.createElement('li');
      var label = document.createElement('span');
      var value = document.createElement('bdi');
      label.textContent = list[i][0];
      value.textContent = list[i][1];
      row.appendChild(label);
      row.appendChild(value);
      rows.appendChild(row);
    }
    byId('agent').textContent = navigator.userAgent;
  }

  function showCard(done) {
    card.className = 'page';
    draw();
    var timer = setInterval(draw, 1000);
    setTimeout(function () {
      clearInterval(timer);
      card.className = 'page hidden';
      done();
    }, CARD_MS);
  }

  // ---------- run ----------

  function loop() {
    round += 1;
    checkOnline(function () {
      playSaved(function () {
        playDirect(function () {
          showCard(loop);
        });
      });
    });
  }

  function begin() {
    if (started) return;
    started = true;
    results.opens += 1;
    keep();
    byId('start').className = 'page hidden';
    card.className = 'page';
    draw();
    stayAwake();
    prepareOfflinePage();
    saveVideo(function () {
      card.className = 'page hidden';
      loop();
    });
    setInterval(keep, 60000);
  }

  document.addEventListener('visibilitychange', function () {
    if (!started) return;
    if (document.hidden) { results.hidden += 1; keep(); } else stayAwake();
  });
  document.addEventListener('fullscreenchange', fullScreenChanged);
  document.addEventListener('webkitfullscreenchange', fullScreenChanged);
  window.addEventListener('pagehide', function () { if (started) keep(); });

  byId('go').onclick = function () {
    askFullScreen();
    begin();
  };
  // Pressing OK later also turns full screen on, if the page started by itself.
  document.addEventListener('click', function () { if (started && fullScreen !== 'yes') askFullScreen(); });
  document.addEventListener('keydown', function (event) {
    if (started && event.keyCode === 13 && fullScreen !== 'yes') askFullScreen();
  });

  byId('go').focus();
  var left = AUTO_START_SEC;
  (function countdown() {
    if (started) return;
    if (left <= 0) { begin(); return; }
    byId('countdown').textContent = 'تبدأ وحدها بعد ' + left + ' ثانية، ولكن بلا ملء الشاشة.';
    left -= 1;
    setTimeout(countdown, 1000);
  }());
}());
