/* Leggo web okuru (Arapça deneme): 14 kitap. Sunucu yok, bağımlılık yok.
   Rotalar: #/ kitaplık, #/kitap/<kimlik> kitap kapağı, #/kitap/<kimlik>/bolum/NN bölüm;
   eski #/bolum/NN kök kitabın (telefono-sbagliato) bölümüne yönlenir.
   Veri: veri/kitaplik.json (küçük dizin), veri/<kimlik>/kitap.json, veri/<kimlik>/bolumNN.json;
   ses adresi = kitap.ses_taban + bolum.ses (göreli, ör. ../leggo-prova-ses1/<kimlik>/cap01.mp3).
   Kalıcı veri yalnız localStorage: "leggo-ar-konum" = {kimlik: "NN"}, "leggo-ar-son" = son kitap.
   Eski "leggo-ar-bolum" (tek kitap sürümü) kök kitabın konumu olarak devralınır. */
(function () {
  "use strict";

  var KOK_KITAP = "telefono-sbagliato";
  var ESKI_ANAHTAR = "leggo-ar-bolum";
  var KONUM_ANAHTAR = "leggo-ar-konum";
  var SON_ANAHTAR = "leggo-ar-son";
  var uyg = document.getElementById("uygulama");
  var ses = document.getElementById("ses");
  var calar = document.getElementById("calar");
  var cubuk = document.getElementById("calar-cubuk");
  var sureYazi = document.getElementById("calar-sure");
  var durumYazi = document.getElementById("calar-durum");
  var kart = document.getElementById("kart");
  var perde = document.getElementById("perde");

  var kitaplik = null;       // veri/kitaplik.json
  var kitaplar = {};         // kimlik -> veri/<kimlik>/kitap.json (önbellek)
  var kitap = null;          // açık kitap
  var bolum = null;          // açık bölüm verisi
  var kelimeler = [];        // açık bölümün kelime span'leri (belirteç sırasıyla)
  var basTablo = [];         // zaman başlangıçları (ikili arama için)
  var simdiki = -1;          // vurgulu belirteç
  var seciliI = -1;          // kartı açık belirteç
  var dongu = 0;             // requestAnimationFrame kimliği
  var yuklemeSayaci = 0;     // eski bölüm isteklerini yok saymak için

  // ---------- yardımcılar ----------
  function el(ad, sinif, metin) {
    var e = document.createElement(ad);
    if (sinif) e.className = sinif;
    if (metin != null) e.textContent = metin;
    return e;
  }
  function it(ad, sinif, metin) {   // İtalyanca öğe: LTR + lang
    var e = el(ad, sinif, metin);
    e.dir = "ltr"; e.lang = "it";
    return e;
  }
  function bdiIt(metin) {
    var b = document.createElement("bdi");
    b.dir = "ltr"; b.lang = "it"; b.textContent = metin;
    return b;
  }
  function sureYaz(sn) {
    if (!isFinite(sn) || sn < 0) sn = 0;
    var d = Math.floor(sn / 60), s = Math.floor(sn % 60);
    return d + ":" + (s < 10 ? "0" : "") + s;
  }
  function dakika(sn) { return Math.max(1, Math.round(sn / 60)) + " د"; }
  function sayac(no) { return "الفصل " + Number(no) + " / " + kitap.bolumler.length; }
  function konumlar() {
    var k = null;
    try { k = JSON.parse(localStorage.getItem(KONUM_ANAHTAR) || "null"); } catch (e) { k = null; }
    if (!k || typeof k !== "object") k = {};
    if (!k[KOK_KITAP]) {          // tek kitap sürümünden kalan konum
      var eski = null;
      try { eski = localStorage.getItem(ESKI_ANAHTAR); } catch (e) { eski = null; }
      if (eski && /^\d\d$/.test(eski)) k[KOK_KITAP] = eski;
    }
    return k;
  }
  function kaydet(kimlik, no) {
    try {
      var k = konumlar();
      k[kimlik] = no;
      localStorage.setItem(KONUM_ANAHTAR, JSON.stringify(k));
      localStorage.setItem(SON_ANAHTAR, kimlik);
    } catch (e) { /* özel kip */ }
  }
  function kitapVar(kimlik) {
    return kitaplik.kitaplar.some(function (x) { return x.kimlik === kimlik; });
  }
  function kalinan(kt) {      // kt: kitap.json; geçerli kalınan bölüm ya da null
    var no = konumlar()[kt.kimlik] || null;
    return kt.bolumler.some(function (b) { return b.no === no; }) ? no : null;
  }
  function sonKitap() {
    var s = null;
    try { s = localStorage.getItem(SON_ANAHTAR); } catch (e) { s = null; }
    var k = konumlar();
    if (s && kitapVar(s) && k[s]) return s;
    if (k[KOK_KITAP]) return KOK_KITAP;   // yalnız eski anahtar varsa
    return null;
  }
  function kitapYukle(kimlik) {
    if (kitaplar[kimlik]) return Promise.resolve(kitaplar[kimlik]);
    return getir("veri/" + kimlik + "/kitap.json").then(function (k) { kitaplar[kimlik] = k; return k; });
  }
  function kitapOzet(kimlik) {
    return kitaplik.kitaplar.filter(function (x) { return x.kimlik === kimlik; })[0];
  }
  function bolumAdresi(kimlik, no) { return "#/kitap/" + kimlik + "/bolum/" + no; }
  function getir(yol) {
    return fetch(yol, { cache: "no-cache" }).then(function (y) {
      if (!y.ok) throw new Error(yol + " " + y.status);
      return y.json();
    });
  }
  function hata(metin) {
    uyg.textContent = "";
    uyg.appendChild(el("p", "hata", metin));
  }
  function karistir(dizi) {
    for (var i = dizi.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = dizi[i]; dizi[i] = dizi[j]; dizi[j] = t;
    }
    return dizi;
  }

  // ---------- yönlendirme ----------
  var rotaSayaci = 0;
  function rota() {
    kartKapat();
    var h = location.hash;
    var eski = /^#\/bolum\/(\d\d)$/.exec(h);
    if (eski) { location.replace(bolumAdresi(KOK_KITAP, eski[1])); return; }
    var m = /^#\/kitap\/([a-z0-9-]+)(?:\/bolum\/(\d\d))?$/.exec(h);
    if (!m || !kitapVar(m[1])) {
      ++rotaSayaci;
      sesBirak();
      kitaplikCiz();
      return;
    }
    var sira = ++rotaSayaci;
    if (!m[2]) sesBirak();
    if (!kitaplar[m[1]]) {
      uyg.textContent = "";
      uyg.appendChild(el("p", "yukleniyor", "جار تحميل الكتاب…"));
    }
    kitapYukle(m[1]).then(function (k) {
      if (sira !== rotaSayaci) return;
      kitap = k;
      if (m[2] && k.bolumler.some(function (b) { return b.no === m[2]; })) bolumAc(m[2]);
      else { sesBirak(); acilis(); }
    }).catch(function () {
      if (sira !== rotaSayaci) return;
      hata("تعذر تحميل الكتاب. تحقق من الاتصال ثم أعد تحميل الصفحة.");
    });
  }

  // ---------- kitaplık ----------
  function kitaplikCiz() {
    bolum = null; kitap = null;
    document.title = "Leggo";
    uyg.textContent = "";
    var bas = el("section", "kapak");
    bas.appendChild(it("h1", "", "Leggo"));
    bas.appendChild(el("p", "tanitim", "روايات قصيرة بالإيطالية السهلة، مع الصوت وشرح الكلمات بالعربية. اختر كتابا."));
    uyg.appendChild(bas);

    var konum = konumlar();
    var son = sonKitap();
    if (son) {
      var oz = kitapOzet(son);
      var devam = el("button", "devam");
      devam.type = "button";
      devam.appendChild(document.createTextNode("تابع من حيث توقفت: "));
      devam.appendChild(bdiIt(oz.baslik));
      devam.appendChild(document.createTextNode("، الفصل " + Number(konum[son]) + " / " + oz.bolum));
      devam.addEventListener("click", function () { location.hash = bolumAdresi(son, konum[son]); });
      uyg.appendChild(devam);
    }

    uyg.appendChild(el("h2", "liste-baslik", "الكتب: " + kitaplik.kitaplar.length));
    var ul = el("ul", "kitaplar");
    kitaplik.kitaplar.forEach(function (x, xi) {
      var li = el("li", x.kimlik === son ? "burada" : "");
      var d = el("button");
      d.type = "button";
      if (x.kapak) {
        var kg = document.createElement("img");
        kg.className = "kapak-k"; kg.alt = ""; kg.loading = "lazy"; kg.decoding = "async";
        kg.width = 600; kg.height = 900;
        kg.src = "veri/" + x.kimlik + "/kapak.jpg";
        d.appendChild(kg);
      }
      var govde = el("span", "kitap-govde");
      var ust = el("span", "kitap-ust");
      ust.appendChild(it("span", "ad", x.baslik));
      if (x.seviye) {
        var sv = el("span", "seviye-k");
        sv.appendChild(bdiIt(x.seviye));
        ust.appendChild(sv);
      }
      govde.appendChild(ust);
      govde.appendChild(el("span", "tanitim-k", x.tanitim));
      var alt = el("span", "kitap-alt");
      alt.appendChild(el("span", "", "الكتاب " + (xi + 1) + " / " + kitaplik.kitaplar.length + "، " + x.bolum + " فصلا"));
      if (konum[x.kimlik]) alt.appendChild(el("span", "rozet", "توقفت عند الفصل " + Number(konum[x.kimlik])));
      govde.appendChild(alt);
      d.appendChild(govde);
      d.addEventListener("click", function () { location.hash = "#/kitap/" + x.kimlik; });
      li.appendChild(d);
      ul.appendChild(li);
    });
    uyg.appendChild(ul);
    window.scrollTo(0, 0);
  }

  // ---------- açılış ----------
  function acilis() {
    bolum = null;
    document.title = "Leggo: " + kitap.baslik;
    uyg.textContent = "";
    var ustK = el("div", "ust");
    var kl0 = el("button", "geri", "المكتبة");
    kl0.type = "button";
    kl0.addEventListener("click", function () { location.hash = "#/"; });
    ustK.appendChild(kl0);
    uyg.appendChild(ustK);
    var kapak = el("section", "kapak");
    if (kitap.kapak) {
      var kb = document.createElement("img");
      kb.className = "kapak-b"; kb.alt = ""; kb.width = 600; kb.height = 900;
      kb.src = "veri/" + kitap.kimlik + "/kapak.jpg";
      kapak.appendChild(kb);
    }
    kapak.appendChild(it("h1", "", kitap.baslik));
    var sv = el("div", "seviye");
    sv.appendChild(document.createTextNode("كتاب بالإيطالية، المستوى "));
    sv.appendChild(bdiIt(kitap.seviye || "A2"));
    sv.appendChild(document.createTextNode("، " + kitap.bolumler.length + " فصلا"));
    kapak.appendChild(sv);
    kapak.appendChild(el("p", "tanitim", kitap.tanitim));
    uyg.appendChild(kapak);

    var k = kalinan(kitap);
    var hedef = k || kitap.bolumler[0].no;
    var devam = el("button", "devam", k ? "تابع من حيث توقفت: " + sayac(k) : "ابدأ القراءة: " + sayac(hedef));
    devam.type = "button";
    devam.addEventListener("click", function () { location.hash = bolumAdresi(kitap.kimlik, hedef); });
    uyg.appendChild(devam);

    var kl = el("section", "kilavuz");
    kl.appendChild(el("h2", "", "كيف تستعمل هذه الصفحة"));
    var ol = el("ol");
    [["المس كلمة", "يظهر معناها بالعربية ونوعها، ومعها الجملة وترجمتها."],
     ["اضغط مطولا على كلمة", "تتلون الجملة كلها وتظهر ترجمتها بالعربية."],
     ["اضغط زر التشغيل أسفل الصفحة", "تستمع إلى الفصل، والكلمة المقروءة تتلون أثناء القراءة."],
     ["في آخر كل فصل", "عبارات مفيدة، كلمات الفصل، وأسئلة قصيرة."]
    ].forEach(function (m) {
      var li = el("li");
      li.appendChild(el("strong", "", m[0] + ": "));
      li.appendChild(document.createTextNode(m[1]));
      ol.appendChild(li);
    });
    kl.appendChild(ol);
    uyg.insertBefore(kl, devam);

    uyg.appendChild(el("h2", "liste-baslik", "الفصول"));
    var ul = el("ul", "liste");
    kitap.bolumler.forEach(function (b) {
      var li = el("li", b.no === k ? "burada" : "");
      var d = el("button");
      d.type = "button";
      d.appendChild(el("span", "no", String(Number(b.no))));
      var ad = it("span", "ad", b.baslik);
      d.appendChild(ad);
      if (b.no === k) d.appendChild(el("span", "rozet", "توقفت هنا"));
      d.appendChild(el("span", "sure", dakika(b.sure)));
      d.addEventListener("click", function () { location.hash = bolumAdresi(kitap.kimlik, b.no); });
      li.appendChild(d);
      ul.appendChild(li);
    });
    uyg.appendChild(ul);
    window.scrollTo(0, 0);
  }

  // ---------- bölüm ----------
  function bolumAc(no) {
    var sira = ++yuklemeSayaci;
    var kt = kitap;
    sesBirak();
    uyg.textContent = "";
    uyg.appendChild(el("p", "yukleniyor", "جار تحميل الفصل…"));
    getir("veri/" + kt.kimlik + "/bolum" + no + ".json").then(function (v) {
      if (sira !== yuklemeSayaci || kitap !== kt) return;
      bolum = v;
      kaydet(kt.kimlik, no);
      bolumCiz();
    }).catch(function () {
      if (sira !== yuklemeSayaci) return;
      hata("تعذرت قراءة الفصل.");
    });
  }

  function bolumCiz() {
    var v = bolum;
    document.title = v.etiket + ": " + v.baslik;
    uyg.textContent = "";
    kelimeler = []; simdiki = -1; seciliI = -1;
    basTablo = v.zaman.map(function (z) { return z[0]; });

    var ust = el("div", "ust");
    var kl = el("button", "geri", "المكتبة");
    kl.type = "button";
    kl.addEventListener("click", function () { location.hash = "#/"; });
    ust.appendChild(kl);
    var geri = el("button", "geri", "الفصول");
    geri.type = "button";
    geri.addEventListener("click", function () { location.hash = "#/kitap/" + kitap.kimlik; });
    ust.appendChild(geri);
    ust.appendChild(el("span", "baslik", sayac(v.no)));
    uyg.appendChild(ust);

    // Metin: ilk paragraf başlık, kelimeler belirteç sırasıyla span.
    var kap = el("article", "metin");
    kap.dir = "ltr"; kap.lang = "it";
    var i = 0;
    v.paragraflar.forEach(function (p, pi) {
      var blok = el(pi === 0 ? "h1" : "p", pi === 0 ? "bolum-baslik" : "");
      p.split(" ").forEach(function (b, bi) {
        if (bi) blok.appendChild(document.createTextNode(" "));
        var s = el("span", "k" + (v.e[i] >= 0 ? " sozluk" : ""), b);
        s.dataset.i = String(i);
        blok.appendChild(s);
        kelimeler.push(s);
        i++;
      });
      kap.appendChild(blok);
      if (pi === 0) {
        var sy = el("p", "sayac", sayac(v.no));
        sy.dir = "rtl"; sy.lang = "ar";
        kap.appendChild(sy);
        var ip = el("p", "ipucu", "المس كلمة لترى معناها. اضغط مطولا لترى ترجمة الجملة.");
        ip.dir = "rtl"; ip.lang = "ar";
        kap.appendChild(ip);
      }
    });
    kap.addEventListener("click", function (olay) {
      var h = olay.target.closest ? olay.target.closest(".k") : null;
      if (uzunOldu) { uzunOldu = false; return; }
      if (h) kartAc(Number(h.dataset.i));
    });
    // uzun basma: cümle çevirisi
    var uzunZ = null, uzunX = 0, uzunY = 0;
    function uzunIptal() { if (uzunZ) { clearTimeout(uzunZ); uzunZ = null; } }
    kap.addEventListener("pointerdown", function (olay) {
      var h = olay.target.closest ? olay.target.closest(".k") : null;
      uzunIptal(); uzunOldu = false;
      if (!h || (olay.pointerType === "mouse" && olay.button !== 0)) return;
      uzunX = olay.clientX; uzunY = olay.clientY;
      uzunZ = setTimeout(function () {
        uzunZ = null; uzunOldu = true; uzunKilit = true;
        if (navigator.vibrate) { try { navigator.vibrate(15); } catch (e) {} }
        kartAc(Number(h.dataset.i), true);
      }, 450);
    });
    kap.addEventListener("pointermove", function (olay) {
      if (uzunZ && (Math.abs(olay.clientX - uzunX) > 10 || Math.abs(olay.clientY - uzunY) > 10)) uzunIptal();
    });
    ["pointerup", "pointercancel", "pointerleave"].forEach(function (ad) { kap.addEventListener(ad, uzunIptal); });
    kap.addEventListener("contextmenu", function (olay) {
      if (olay.target.closest && olay.target.closest(".k")) olay.preventDefault();
    });
    uyg.appendChild(kap);

    uyg.appendChild(bolumSonu(v));
    sesKur(v);
    window.scrollTo(0, 0);
  }

  function bolumSonu(v) {
    var s = el("section", "bolum-sonu");
    if (v.kaliplar.length) {
      s.appendChild(el("h2", "", "العبارات"));
      s.appendChild(el("p", "aciklama", "عبارات مفيدة من هذا الفصل."));
      v.kaliplar.forEach(function (k) {
        var d = el("div", "kalip");
        d.appendChild(it("p", "it", k.it));
        d.appendChild(el("p", "ar", k.ar));
        if (k.not) d.appendChild(el("p", "not", k.not));
        s.appendChild(d);
      });
    }
    if (v.parole.length) {
      var h = el("h2");
      h.appendChild(bdiIt("Parole utili"));
      h.appendChild(document.createTextNode(": كلمات مفيدة"));
      s.appendChild(h);
      var g = el("div", "parolalar");
      v.parole.forEach(function (p) {
        var d = el("div", "parola");
        d.appendChild(it("p", "it", p.it));
        d.appendChild(el("p", "ar", p.ar));
        g.appendChild(d);
      });
      s.appendChild(g);
    }
    if (v.sorular.length) {
      s.appendChild(el("h2", "", "أسئلة الفهم"));
      s.appendChild(el("p", "aciklama", "اختر الإجابة الصحيحة. بعد الإجابة ترى الجملة من النص."));
      v.sorular.forEach(function (q, qi) { s.appendChild(soruCiz(q, qi, v.sorular.length)); });
    }
    var gz = el("nav", "gezinti");
    var sira = kitap.bolumler.map(function (b) { return b.no; }).indexOf(v.no);
    if (sira > 0) {
      var o = el("button", "", "الفصل السابق");
      o.type = "button";
      o.addEventListener("click", function () { location.hash = bolumAdresi(kitap.kimlik, kitap.bolumler[sira - 1].no); });
      gz.appendChild(o);
    }
    if (sira < kitap.bolumler.length - 1) {
      var n = el("button", "ana", "الفصل التالي");
      n.type = "button";
      n.addEventListener("click", function () { location.hash = bolumAdresi(kitap.kimlik, kitap.bolumler[sira + 1].no); });
      gz.appendChild(n);
    } else {
      var a = el("button", "ana", "انتهى الكتاب: العودة إلى المكتبة");
      a.type = "button";
      a.addEventListener("click", function () { location.hash = "#/"; });
      gz.appendChild(a);
    }
    s.appendChild(gz);
    return s;
  }

  function soruCiz(q, qi, toplam) {
    var d = el("div", "soru");
    d.appendChild(el("p", "sayac-k", "السؤال " + (qi + 1) + " / " + toplam));
    d.appendChild(it("p", "it", q.soru));
    if (q.ar) d.appendChild(el("p", "ar", q.ar));
    var kutu = el("div");
    var alt = el("div");
    function kur() {
      kutu.textContent = ""; alt.textContent = "";
      karistir([0, 1, 2]).forEach(function (si) {
        var b = it("button", "secenek", q.secenekler[si]);
        b.type = "button";
        b.addEventListener("click", function () {
          var dogru = si === q.dogru;
          Array.prototype.forEach.call(kutu.children, function (c) { c.disabled = true; });
          b.classList.add(dogru ? "dogru" : "yanlis");
          if (!dogru) {
            Array.prototype.forEach.call(kutu.children, function (c) {
              if (Number(c.dataset.s) === q.dogru) c.classList.add("dogru");
            });
          }
          alt.appendChild(el("p", "sonuc " + (dogru ? "iyi" : "kotu"), dogru ? "صحيح" : "خطأ"));
          if (q.kanit) {
            var k = el("div", "kanit");
            k.appendChild(el("p", "etiket", "من النص"));
            k.appendChild(it("p", "it", q.kanit));
            if (q.kanit_ar) k.appendChild(el("p", "ar", q.kanit_ar));
            alt.appendChild(k);
          }
          var t = el("button", "tekrar", "حاول مرة أخرى");
          t.type = "button";
          t.addEventListener("click", kur);
          alt.appendChild(t);
        });
        b.dataset.s = String(si);
        kutu.appendChild(b);
      });
    }
    kur();
    d.appendChild(kutu);
    d.appendChild(alt);
    return d;
  }

  // ---------- kelime kartı ----------
  function cumleBul(i) {
    var c = bolum.cumleler;
    for (var k = 0; k < c.length; k++) if (c[k][0] <= i && i <= c[k][1]) return c[k];
    return null;
  }
  var uzunOldu = false, cumleAralik = null;
  function cumleIsaret(c, ekle) {
    if (!c) return;
    for (var k = c[0]; k <= c[1]; k++) if (kelimeler[k]) kelimeler[k].classList.toggle("cumle-secili", ekle);
  }
  function kartAc(i, yalnizCumle) {
    if (!bolum) return;
    if (seciliI >= 0 && kelimeler[seciliI]) kelimeler[seciliI].classList.remove("secili");
    cumleIsaret(cumleAralik, false); cumleAralik = null;
    seciliI = i;
    kart.classList.toggle("cumle-modu", !!yalnizCumle);
    if (yalnizCumle) { cumleAralik = cumleBul(i); cumleIsaret(cumleAralik, true); }
    else kelimeler[i].classList.add("secili");
    var g = bolum.e[i] >= 0 ? bolum.sozluk[bolum.e[i]] : null;
    document.getElementById("kart-kelime").textContent = kelimeler[i].textContent;
    var lemma = document.getElementById("kart-lemma");
    var tur = document.getElementById("kart-tur");
    lemma.textContent = g ? g.l : "";
    tur.textContent = g ? g.t : "";
    lemma.parentNode.hidden = !(g && (g.l || g.t));
    document.getElementById("kart-anlam").textContent = g && g.a ? g.a : "لا يوجد شرح لهذه الكلمة بعد.";
    document.getElementById("kart-not").textContent = g ? g.n : "";
    var c = cumleBul(i);
    var cIt = c ? bolum.paragraflar.join(" ").split(" ").slice(c[0], c[1] + 1).join(" ") : "";
    document.getElementById("kart-it").textContent = cIt;
    document.getElementById("kart-ar").textContent = c ? c[2] : "";
    kart.hidden = false;
    perde.hidden = false;
    kart.scrollTop = 0;
  }
  function kartKapat() {
    kart.hidden = true;
    perde.hidden = true;
    if (seciliI >= 0 && kelimeler[seciliI]) kelimeler[seciliI].classList.remove("secili");
    cumleIsaret(cumleAralik, false); cumleAralik = null;
    seciliI = -1;
  }
  document.getElementById("kart-kapat").addEventListener("click", kartKapat);
  // uzun basmada parmak kalkarken gelen dokunma perdeye düşüp kartı kapatmasın
  var uzunKilit = false;
  ["pointerup", "pointercancel"].forEach(function (ad) {
    document.addEventListener(ad, function () { if (uzunKilit) setTimeout(function () { uzunKilit = false; }, 400); }, true);
  });
  perde.addEventListener("click", function () { if (!uzunKilit) kartKapat(); });
  document.addEventListener("keydown", function (o) { if (o.key === "Escape") kartKapat(); });
  document.getElementById("kart-dinle").addEventListener("click", function () {
    if (seciliI < 0 || !bolum) return;
    var c = cumleBul(seciliI);
    var hedef = bolum.zaman[c ? c[0] : seciliI][0];
    kartKapat();
    oynatBuradan(hedef);
  });

  // ---------- ses ve vurgu ----------
  function sesKur(v) {
    ses.pause();
    ses.preload = "none";
    ses.src = kitap.ses_taban + v.ses;   // preload yok: kullanıcı oynatınca iner
    cubuk.max = String(v.sure);
    cubuk.value = "0";
    sureYazi.textContent = "0:00 / " + sureYaz(v.sure);
    durumYazi.textContent = "";
    calar.hidden = false;
    document.body.classList.add("calar-acik");
    calar.classList.remove("caliyor");
  }
  function sesBirak() {
    cancelAnimationFrame(dongu);
    ses.pause();
    ses.removeAttribute("src");
    try { ses.load(); } catch (e) { /* yok say */ }
    calar.hidden = true;
    calar.classList.remove("caliyor");
    document.body.classList.remove("calar-acik");
    kelimeler = []; simdiki = -1;
  }
  function oynatBuradan(sn) {
    try { ses.currentTime = sn; } catch (e) { /* metadata yoksa aşağıda */ }
    if (ses.readyState < 1) {
      ses.addEventListener("loadedmetadata", function bir() {
        ses.removeEventListener("loadedmetadata", bir);
        ses.currentTime = sn;
      });
    }
    oynat();
  }
  function oynat() {
    var p = ses.play();
    if (p && p.catch) p.catch(function (e) {
      if (e && e.name === "AbortError") return;
      durumYazi.textContent = "تعذر تشغيل الصوت";
    });
  }
  function konumBul(t) {
    // t anında konuşulan belirteç: bas <= t olan son belirteç (ikili arama).
    var lo = 0, hi = basTablo.length - 1, sonuc = -1;
    while (lo <= hi) {
      var orta = (lo + hi) >> 1;
      if (basTablo[orta] <= t) { sonuc = orta; lo = orta + 1; } else hi = orta - 1;
    }
    return sonuc;
  }
  function vurgula() {
    if (!bolum) return;
    var t = ses.currentTime;
    var i = konumBul(t + 0.03);
    if (i !== simdiki) {
      if (simdiki >= 0 && kelimeler[simdiki]) kelimeler[simdiki].classList.remove("simdi");
      simdiki = i;
      if (i >= 0 && kelimeler[i]) {
        kelimeler[i].classList.add("simdi");
        if (!ses.paused && kart.hidden) gorunurYap(kelimeler[i]);
      }
    }
    cubuk.value = String(t);
    sureYazi.textContent = sureYaz(t) + " / " + sureYaz(bolum.sure);
  }
  function gorunurYap(s) {
    var r = s.getBoundingClientRect();
    var alt = window.innerHeight - (calar.hidden ? 0 : calar.offsetHeight) - 24;
    if (r.top < 60 || r.bottom > alt) {
      window.scrollBy({ top: r.top - window.innerHeight * 0.33, behavior: "smooth" });
    }
  }
  function dondur() {
    vurgula();
    if (!ses.paused) dongu = requestAnimationFrame(dondur);
  }
  ses.addEventListener("play", function () {
    calar.classList.add("caliyor");
    document.getElementById("calar-oynat").setAttribute("aria-label", "إيقاف مؤقت");
    cancelAnimationFrame(dongu);
    dongu = requestAnimationFrame(dondur);
  });
  ses.addEventListener("pause", function () {
    calar.classList.remove("caliyor");
    document.getElementById("calar-oynat").setAttribute("aria-label", "تشغيل");
    cancelAnimationFrame(dongu);
    vurgula();
  });
  ses.addEventListener("waiting", function () { durumYazi.textContent = "جار تحميل الصوت…"; });
  ses.addEventListener("playing", function () { durumYazi.textContent = ""; });
  ses.addEventListener("seeked", vurgula);
  ses.addEventListener("ended", function () { durumYazi.textContent = "انتهى الفصل"; });
  ses.addEventListener("error", function () {
    if (!ses.getAttribute("src")) return;
    durumYazi.textContent = "تعذر تحميل الصوت. يمكنك قراءة النص.";
  });
  document.getElementById("calar-oynat").addEventListener("click", function () {
    if (ses.paused) oynat(); else ses.pause();
  });
  document.getElementById("calar-geri").addEventListener("click", function () {
    oynatBuradan(Math.max(0, ses.currentTime - 10));
  });
  document.getElementById("calar-ileri").addEventListener("click", function () {
    if (bolum) oynatBuradan(Math.min(bolum.sure, ses.currentTime + 10));
  });
  cubuk.addEventListener("input", function () {
    try { ses.currentTime = Number(cubuk.value); } catch (e) { /* metadata yok */ }
    vurgula();
  });

  // Test kancası (başsız denetim için): salt okunur durum.
  window.leggoDurum = function () {
    return { kitap: kitap && kitap.kimlik, bolum: bolum && bolum.no, sesAdres: ses.getAttribute("src"), simdiki: simdiki, zaman: ses.currentTime,
             duraklatildi: ses.paused, hazir: ses.readyState, kartAcik: !kart.hidden };
  };

  // ---------- başlat ----------
  getir("veri/kitaplik.json").then(function (k) {
    kitaplik = k;
    window.addEventListener("hashchange", rota);
    rota();
  }).catch(function () {
    hata("تعذر تحميل الكتاب. تحقق من الاتصال ثم أعد تحميل الصفحة.");
  });
})();
