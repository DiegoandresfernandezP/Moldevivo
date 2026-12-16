/* Molde Vivo: catálogo, pedido por WhatsApp y videos.
   Reglas de seguridad de este archivo:
   - Todo dato externo (JSON, almacenamiento local) se valida antes de usarse.
   - La interfaz se arma con createElement y textContent. Nunca se usa innerHTML.
   - Los videos solo se incrustan desde Instagram, TikTok y YouTube, y solo al presionar reproducir.
   - No hay formularios ni peticiones a otros sitios: el pedido sale como un enlace de WhatsApp. */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var COP = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
  var CLAVE = 'mv-pedido-v1';
  var cfg = { whatsapp: null, instagram: null, tiktok: null, youtube: null, videos: [] };
  var productos = [], porId = {}, categoria = 'Todo', busqueda = '', filtro = '';
  var cliente = { nombre: '', apellido: '', lugar: '' };
  var pedido = { codigo: null, items: [] };

  /* ---------- utilidades ---------- */
  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'style' || k === 'srcdoc' || k.slice(0, 2) === 'on') return;
      else e.setAttribute(k, v === true ? '' : String(v));
    });
    (kids || []).forEach(function (c) {
      if (c === null || c === undefined) return;
      e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return e;
  }
  function vaciar(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function texto(v, max) {
    return typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '';
  }
  function numero(v, min, max, def) { v = Number(v); return isFinite(v) && v >= min && v <= max ? v : def; }
  function urlRed(u, dominios) {
    var x;
    try { x = new URL(u); } catch (e) { return null; }
    if (x.protocol !== 'https:') return null;
    return dominios.indexOf(x.hostname.replace(/^www\./, '')) >= 0 ? x.origin + x.pathname : null;
  }
  function abrir(d) { if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', ''); }
  function cerrar(d) { if (typeof d.close === 'function') d.close(); else d.removeAttribute('open'); }
  function avisar(msg) { var s = $('#estado'); s.textContent = ''; setTimeout(function () { s.textContent = msg; }, 50); }
  function enlaceWA(msg) { return 'https://wa.me/' + cfg.whatsapp + '?text=' + encodeURIComponent(msg); }

  /* ---------- validación de datos ---------- */
  function limpiarConfig(raw) {
    raw = raw && typeof raw === 'object' ? raw : {};
    cfg.whatsapp = /^\d{10,15}$/.test(String(raw.whatsapp || '')) ? String(raw.whatsapp) : null;
    cfg.instagram = urlRed(raw.instagram, ['instagram.com']);
    cfg.tiktok = urlRed(raw.tiktok, ['tiktok.com']);
    cfg.youtube = urlRed(raw.youtube, ['youtube.com', 'm.youtube.com', 'youtu.be']);
    cfg.videos = Array.isArray(raw.videos) ? raw.videos.slice(0, 12).map(function (v) {
      return { url: texto(v && v.url, 300), titulo: texto(v && v.titulo, 80) };
    }) : [];
  }
  function limpiarProducto(p) {
    if (!p || typeof p !== 'object') return null;
    var id = texto(p.id, 40);
    if (!/^[\w-]{1,40}$/.test(id)) return null;
    var nombre = texto(p.nombre, 80), precio = numero(p.precio, 1, 10000000, 0);
    if (!nombre || !precio) return null;
    var mats = (Array.isArray(p.materiales) ? p.materiales : []).slice(0, 8).map(function (m) {
      var n = texto(m && m.nombre, 30);
      if (!n) return null;
      var cols = (Array.isArray(m.colores) ? m.colores : []).slice(0, 16).map(function (c) { return texto(c, 30); }).filter(Boolean);
      return { nombre: n, colores: cols, precio: Math.round(numero(m && m.precio, 0, 10000000, 0)) };
    }).filter(Boolean);
    /* En la página solo se ofrece PLA. Los demás materiales se manejan en la app. */
    var pla = mats.filter(function (m) { return norm(m.nombre) === 'pla'; });
    if (pla.length) mats = pla;
    var fotos = (Array.isArray(p.fotos) ? p.fotos : (p.foto ? [p.foto] : [])).slice(0, 6).filter(function (f) {
      return typeof f === 'string' && /^img\/[a-z0-9._-]{1,80}\.(jpe?g|png|webp)$/i.test(f);
    });
    var video = videoDe(texto(p.video, 300)) ? texto(p.video, 300) : '';
    return {
      id: id, nombre: nombre, categoria: texto(p.categoria, 40) || 'Otros', precio: Math.round(precio),
      foto: fotos[0] || '', fotos: fotos, video: video, descripcion: texto(p.descripcion, 500), medidas: texto(p.medidas, 80),
      disponible: p.disponible === true, ejemplo: p.ejemplo === true, materiales: mats,
      disponibles: (Array.isArray(p.disponibles) ? p.disponibles : []).slice(0, 60).map(function (v) {
        return { material: texto(v && v.material, 30), color: texto(v && v.color, 30) };
      }).filter(function (v) { return v.material; })
    };
  }

  /* ---------- pedido (se guarda solo en este navegador) ---------- */
  function nuevoCodigo() {
    var A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', b = new Uint8Array(3), s = '', d = new Date(), i;
    if (window.crypto && window.crypto.getRandomValues) window.crypto.getRandomValues(b);
    else for (i = 0; i < 3; i++) b[i] = Math.floor(Math.random() * 256);
    for (i = 0; i < 3; i++) s += A.charAt(b[i] % A.length);
    return 'MV-' + String(d.getFullYear()).slice(2) + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2) + '-' + s;
  }
  function cargarPedido() {
    try {
      var raw = JSON.parse(localStorage.getItem(CLAVE) || 'null'), items = [];
      if (!raw || !/^MV-\d{6}-[A-HJ-NP-Z2-9]{3}$/.test(raw.codigo) || !Array.isArray(raw.items)) return;
      raw.items.slice(0, 50).forEach(function (it) {
        if (!it || !porId[it.id]) return;
        var ms = porId[it.id].materiales, mat = texto(it.material, 30);
        if (ms.length && !ms.some(function (m) { return m.nombre === mat; })) mat = ms[0].nombre;
        items.push({ id: it.id, material: mat, color: texto(it.color, 30), nota: texto(it.nota, 200), cantidad: Math.round(numero(it.cantidad, 1, 99, 1)) });
      });
      if (items.length) pedido = { codigo: raw.codigo, items: items };
    } catch (e) { /* sin almacenamiento: el pedido vive solo en esta visita */ }
  }
  function guardarPedido() {
    try {
      if (pedido.items.length) localStorage.setItem(CLAVE, JSON.stringify(pedido)); else localStorage.removeItem(CLAVE);
    } catch (e) { /* ignorar */ }
  }
  function agregarItem(it) {
    if (!pedido.codigo) pedido.codigo = nuevoCodigo();
    var igual = pedido.items.filter(function (x) {
      return x.id === it.id && x.material === it.material && x.color === it.color && x.nota === it.nota;
    })[0];
    if (igual) igual.cantidad = Math.min(99, igual.cantidad + it.cantidad);
    else if (pedido.items.length < 50) pedido.items.push(it);
    guardarPedido(); actualizarFab();
  }
  /* Las categorías se comparan sin distinguir mayúsculas ni tildes: "navidad" y "Navidad" son la misma colección. */
  function norm(s) { return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }
  function canonizar(lista) {
    var mapa = {};
    lista.forEach(function (p) {
      var k = norm(p.categoria);
      if (!mapa[k]) mapa[k] = p.categoria.charAt(0).toUpperCase() + p.categoria.slice(1);
      p.categoria = mapa[k];
    });
  }
  /* Enlaces que se pueden compartir: #cat=Navidad abre una colección y #p=id abre un producto. */
  function hashCategoria() { return categoria === 'Todo' ? '' : '#cat=' + encodeURIComponent(categoria); }
  function fijarHash(h0) { try { window.history.replaceState(null, '', window.location.pathname + window.location.search + h0); } catch (e) { /* sin historial */ } }
  function aplicarHash() {
    var h0 = window.location.hash || '', mc = /^#cat=(.+)$/.exec(h0), mp = /^#p=([\w-]{1,40})$/.exec(h0), v = '';
    if (mc) {
      try { v = decodeURIComponent(mc[1]); } catch (e) { v = ''; }
      var hit = null;
      productos.forEach(function (p) { if (norm(p.categoria) === norm(v)) hit = p.categoria; });
      if (hit) {
        categoria = hit; renderFiltros(); renderGrilla();
        var sec = $('#catalogo'); if (sec && sec.scrollIntoView) sec.scrollIntoView();
      }
    } else if (mp && porId[mp[1]]) { abrirProducto(porId[mp[1]]); }
  }
  function compartir(txt, url, boton) {
    if (navigator.share) { navigator.share({ title: 'Molde Vivo', text: txt, url: url }).catch(function () { /* el usuario canceló */ }); return; }
    var aviso = function (t) { var antes = boton.textContent; boton.textContent = t; setTimeout(function () { boton.textContent = antes; }, 2200); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(function () { aviso('Enlace copiado'); }, function () { aviso('Copia la dirección del navegador'); });
    else aviso('Copia la dirección del navegador');
  }
  function precioDe(p, material) {
    var m = p.materiales.filter(function (x) { return x.nombre === material; })[0];
    return m && m.precio > 0 ? m.precio : p.precio;
  }
  function textoPrecio(p) {
    var ps = p.materiales.length ? p.materiales.map(function (m) { return precioDe(p, m.nombre); }) : [p.precio];
    var min = Math.min.apply(null, ps), max = Math.max.apply(null, ps);
    return (min !== max ? 'Desde ' : '') + COP.format(min);
  }
  function hayExistencia(p, material, color) {
    if (!p.disponibles.length) return p.disponible;
    return p.disponibles.some(function (v) { return v.material === material && (!color || v.color === color); });
  }
  function total() { return pedido.items.reduce(function (s, it) { return s + precioDe(porId[it.id], it.material) * it.cantidad; }, 0); }
  function actualizarFab() {
    var n = pedido.items.reduce(function (s, it) { return s + it.cantidad; }, 0), f = $('#fab');
    f.hidden = n === 0; $('#fab-n').textContent = String(n);
  }
  function mensaje() {
    var l = ['Hola Molde Vivo, quiero hacer este pedido (' + pedido.codigo + '):', ''];
    pedido.items.forEach(function (it, i) {
      var p = porId[it.id], o = [it.material, it.color].filter(Boolean).join(', ');
      l.push((i + 1) + '. ' + p.nombre + (o ? ' (' + o + ')' : '') + ', cantidad ' + it.cantidad + ', ' + COP.format(precioDe(p, it.material) * it.cantidad));
      if (it.nota) l.push('   Nota: ' + it.nota);
    });
    l.push('', 'Total estimado: ' + COP.format(total()));
    var quien = texto(cliente.nombre + ' ' + cliente.apellido, 100), donde = texto(cliente.lugar, 100);
    if (quien) l.push('Nombre: ' + quien);
    if (donde) l.push('Entrega en: ' + donde);
    l.push( '¿Me confirmas el precio final y el tiempo de entrega?');
    return l.join('\n');
  }

  /* ---------- catálogo ---------- */
  function rango(c) { return c === 'Todo' ? 0 : norm(c) === 'promos del mes' ? 1 : 2; }
  function precioMin(p) {
    return p.materiales.length ? Math.min.apply(null, p.materiales.map(function (m) { return precioDe(p, m.nombre); })) : p.precio;
  }
  var FILTROS = [
    { id: '', texto: 'Para ti', pasa: function () { return true; } },
    { id: 'ya', texto: 'Listos ya', pasa: function (p) { return p.disponible; } },
    { id: '20', texto: 'Hasta $20 mil', pasa: function (p) { return precioMin(p) <= 20000; } },
    { id: '50', texto: 'Hasta $50 mil', pasa: function (p) { return precioMin(p) <= 50000; } }
  ];
  function elegirCategoria(c) {
    categoria = c; fijarHash(hashCategoria()); renderFiltros(); renderGrilla();
  }
  function renderCirculos() {
    var cont = $('#circulos'), cats = [];
    productos.forEach(function (p) { if (cats.indexOf(p.categoria) < 0) cats.push(p.categoria); });
    vaciar(cont);
    cats.forEach(function (c) {
      var con = productos.filter(function (p) { return p.categoria === c && p.foto; })[0];
      var cara = con ? h('img', { src: con.foto, alt: '', width: '148', height: '148' }) : h('span', { class: 'cara', text: c.charAt(0) });
      var b = h('button', { class: 'circulo', type: 'button', 'aria-pressed': String(c === categoria) }, [cara, h('span', { text: c })]);
      b.addEventListener('click', function () { elegirCategoria(categoria === c ? 'Todo' : c); });
      cont.appendChild(b);
    });
    var idea = h('a', { class: 'circulo', href: '#idea' }, [h('span', { class: 'cara', text: '+', 'aria-hidden': 'true' }), h('span', { text: 'Tu idea' })]);
    cont.appendChild(idea);
  }
  function renderFiltros() {
    var cont = $('#filtros');
    vaciar(cont);
    FILTROS.forEach(function (f) {
      var b = h('button', { class: 'chip', type: 'button', 'aria-pressed': String(f.id === filtro && (f.id !== '' || categoria === 'Todo')), text: f.texto });
      b.addEventListener('click', function () {
        if (f.id === '') { filtro = ''; elegirCategoria('Todo'); } else { filtro = filtro === f.id ? '' : f.id; renderFiltros(); renderGrilla(); }
      });
      cont.appendChild(b);
    });
    Array.prototype.forEach.call(document.querySelectorAll('#circulos button'), function (b) {
      b.setAttribute('aria-pressed', String(b.textContent === categoria));
    });
  }
  function tarjeta(p, i) {
    var media = h('span', { class: 'media f' + [0, 1, 1, 0, 2][i % 5] });
    if (p.foto) media.appendChild(h('img', { src: p.foto, alt: '', loading: 'lazy', width: '640', height: '640' }));
    else {
      var m = h('span', { class: 'm', 'data-capas': '11', 'data-acento': '2', 'aria-hidden': 'true' });
      media.appendChild(m); window.MoldeVivo.dibujarMarca(m);
    }
    if (p.disponible) media.appendChild(h('span', { class: 'listo', text: 'Listo para entregar' }));
    if (p.video) media.appendChild(h('span', { class: 'insignia', text: 'Video' }));
    var btn = h('button', { class: 'tarjeta', type: 'button' }, [media,
      h('span', { class: 'nombre', text: p.nombre }),
      h('span', { class: 'precio', text: textoPrecio(p) })]);
    btn.addEventListener('click', function () { abrirProducto(p); });
    return btn;
  }
  function columnas() { return window.innerWidth < 700 ? 2 : window.innerWidth < 1000 ? 3 : 4; }
  var nCols = columnas();
  function renderGrilla() {
    var f = FILTROS.filter(function (x) { return x.id === filtro; })[0];
    var g = $('#grilla'), lista = productos.filter(function (p) {
      if (categoria !== 'Todo' && p.categoria !== categoria) return false;
      if (!f.pasa(p)) return false;
      var t = norm(p.nombre + ' ' + p.categoria + ' ' + p.descripcion);
      return norm(busqueda).split(/\s+/).every(function (w) { return t.indexOf(w) >= 0; });
    });
    vaciar(g);
    var pdf = $('#lnk-pdf'); if (pdf) pdf.href = 'catalogo.html' + hashCategoria();
    if (!lista.length) { g.appendChild(h('p', { class: 'estado', text: 'No encontramos nada así. Prueba con otro filtro u otra palabra, o escríbenos por WhatsApp.' })); return; }
    nCols = columnas();
    var cols = [], i;
    for (i = 0; i < nCols; i++) { cols.push(h('div', { class: 'col' })); g.appendChild(cols[i]); }
    lista.forEach(function (p, k) { cols[k % nCols].appendChild(tarjeta(p, k)); });
  }
  /* Se quita sola al terminar el 19 de diciembre, hora de Colombia. */
  (function () {
    var hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    $('#franja').hidden = !(hoy >= '2026-12-01' && hoy <= '2026-12-19');
  })();
  function portada() {
    var con = productos.filter(function (p) { return p.disponible && p.foto; })[0] || productos.filter(function (p) { return p.foto; })[0];
    if (con) { var img = $('#hero-foto'); img.src = con.foto; img.hidden = false; }
    var mes = new Date().getMonth(), nav = productos.filter(function (p) { return norm(p.categoria) === 'navidad'; })[0];
    if ((mes === 10 || mes === 11) && nav) {
      $('#h-hero').textContent = 'Esta Navidad, hecha capa por capa';
      var cta = $('#hero-cta'); cta.textContent = 'Ver la colección'; cta.href = '#cat=' + encodeURIComponent(nav.categoria);
    }
  }

  /* ---------- ventana de opciones de un producto ---------- */
  function galeria(p) {
    var caja = h('div', { class: 'galeria' }), visor = h('div', { class: 'visor' }), tira = h('div', { class: 'tira' }), botones = [], items = [];
    p.fotos.forEach(function (f, i) { items.push({ tipo: 'foto', src: f, alt: p.nombre + ', foto ' + (i + 1) }); });
    var vd = p.video ? videoDe(p.video) : null;
    if (vd) items.push({ tipo: 'video', d: vd });
    caja.appendChild(visor);
    if (!items.length) {
      var m = h('span', { class: 'm', 'data-capas': '11', 'aria-hidden': 'true' });
      visor.appendChild(m); window.MoldeVivo.dibujarMarca(m);
      return caja;
    }
    function mostrar(i) {
      vaciar(visor);
      if (items[i].tipo === 'foto') visor.appendChild(h('img', { src: items[i].src, alt: items[i].alt, width: '800', height: '600' }));
      else visor.appendChild(fachada({ d: items[i].d, titulo: p.nombre }));
      botones.forEach(function (b, j) { b.setAttribute('aria-pressed', String(j === i)); });
    }
    items.forEach(function (it, i) {
      var b = h('button', { type: 'button', class: 'mini', 'aria-label': it.tipo === 'foto' ? 'Ver foto ' + (i + 1) : 'Ver el video', 'aria-pressed': 'false' });
      b.appendChild(it.tipo === 'foto' ? h('img', { src: it.src, alt: '', loading: 'lazy', width: '96', height: '72' }) : h('span', { class: 'mini-video', text: '▶ Video' }));
      b.addEventListener('click', function () { mostrar(i); });
      botones.push(b); tira.appendChild(b);
    });
    if (items.length > 1) caja.appendChild(tira);
    mostrar(0);
    return caja;
  }
  function abrirProducto(p) {
    var cuerpo = $('#dp-cuerpo'), dlg = $('#dlg-producto'), info = h('div', { class: 'info' }), selMat = null, selCol = null, colWrap = h('div');
    fijarHash('#p=' + p.id);
    var precioEl = h('p', { class: 'precio', text: '' }), dispEl = h('p', { class: 'aclara', text: '' });
    vaciar(cuerpo);
    function materialElegido() { return selMat ? selMat.value : p.materiales.length ? p.materiales[0].nombre : ''; }
    function actual() {
      var mat = materialElegido(), col = selCol ? selCol.value : '';
      precioEl.textContent = COP.format(precioDe(p, mat));
      dispEl.textContent = hayExistencia(p, mat, col) ? 'Disponible ahora.' : 'Se imprime a pedido. Te confirmamos el tiempo de entrega por WhatsApp.';
    }
    function pintarColores() {
      vaciar(colWrap);
      var mat = p.materiales.length ? p.materiales[selMat ? selMat.selectedIndex : 0] : null;
      if (mat && mat.colores.length) {
        selCol = h('select', { id: 'dp-col' }, mat.colores.map(function (c) { return h('option', { value: c, text: c }); }));
        selCol.addEventListener('change', actual);
        colWrap.appendChild(h('div', { class: 'campo' }, [h('label', { for: 'dp-col', text: 'Color' }), selCol]));
      } else {
        selCol = null;
        colWrap.appendChild(h('p', { class: 'aclara', text: p.materiales.length ? 'El color lo definimos contigo por WhatsApp.' : 'El color lo definimos contigo por WhatsApp.' }));
      }
      actual();
    }
    info.appendChild(h('h3', { id: 'dp-titulo', text: p.nombre }));
    info.appendChild(precioEl);
    if (p.medidas) info.appendChild(h('p', { class: 'medidas', text: 'Medidas: ' + p.medidas }));
    if (p.descripcion) info.appendChild(h('p', { class: 'desc', text: p.descripcion }));
    if (p.materiales.length > 1) {
      selMat = h('select', { id: 'dp-mat' }, p.materiales.map(function (m) { return h('option', { value: m.nombre, text: m.nombre }); }));
      selMat.addEventListener('change', pintarColores);
      info.appendChild(h('div', { class: 'campo' }, [h('label', { for: 'dp-mat', text: 'Material' }), selMat]));
    }
    info.appendChild(colWrap); pintarColores();
    info.appendChild(dispEl);
    var cant = h('input', { id: 'dp-cant', type: 'number', inputmode: 'numeric', min: '1', max: '99', value: '1' });
    var nota = h('textarea', { id: 'dp-nota', maxlength: '200', placeholder: 'Por ejemplo: para quién es o la fecha en que lo necesitas' });
    info.appendChild(h('div', { class: 'campo' }, [h('label', { for: 'dp-cant', text: 'Cantidad' }), cant]));
    info.appendChild(h('div', { class: 'campo' }, [h('label', { for: 'dp-nota', text: 'Notas (opcional)' }), nota]));
    var cancelar = h('button', { class: 'btn btn-ghost', type: 'button', text: 'Cerrar' });
    var agregar = h('button', { class: 'btn', type: 'button', text: 'Agregar al pedido' });
    cancelar.addEventListener('click', function () { cerrar(dlg); });
    agregar.addEventListener('click', function () {
      agregarItem({ id: p.id, material: materialElegido(), color: selCol ? selCol.value : '', nota: texto(nota.value, 200), cantidad: Math.round(numero(cant.value, 1, 99, 1)) });
      cerrar(dlg); avisar(p.nombre + ' agregado al pedido');
    });
    info.appendChild(h('div', { class: 'fila' }, [cancelar, agregar]));
    var urlP = window.location.origin + window.location.pathname + '#p=' + p.id, txtP = p.nombre + ' (' + textoPrecio(p) + ') en Molde Vivo';
    var comp = h('button', { class: 'btn btn-sec', type: 'button', text: 'Compartir' });
    comp.addEventListener('click', function () { compartir(txtP, urlP, comp); });
    info.appendChild(h('div', { class: 'fila' }, [comp, h('a', { class: 'btn btn-sec', href: 'https://wa.me/?text=' + encodeURIComponent(txtP + ': ' + urlP), target: '_blank', rel: 'noopener noreferrer', text: 'Enviar por WhatsApp' })]));
    cuerpo.appendChild(h('div', { class: 'detalle' }, [galeria(p), info]));
    abrir(dlg);
  }

  /* ---------- ventana del pedido ---------- */
  function renderPedido() {
    var c = $('#dpe-cuerpo'), dlg = $('#dlg-pedido');
    vaciar(c);
    c.appendChild(h('h3', { id: 'dpe-titulo', text: 'Mi pedido' }));
    if (!pedido.items.length) {
      var seguir = h('button', { class: 'btn', type: 'button', text: 'Ver catálogo' });
      seguir.addEventListener('click', function () { cerrar(dlg); });
      c.appendChild(h('p', { text: 'Todavía no has agregado piezas.' })); c.appendChild(seguir);
      return;
    }
    c.appendChild(h('p', { class: 'aclara', text: 'Código del pedido: ' + pedido.codigo }));
    pedido.items.forEach(function (it, i) {
      var p = porId[it.id], det = [it.material, it.color].filter(Boolean).join(', ');
      var menos = h('button', { type: 'button', 'aria-label': 'Quitar una unidad de ' + p.nombre, text: '−' });
      var mas = h('button', { type: 'button', 'aria-label': 'Agregar una unidad de ' + p.nombre, text: '+' });
      var quitar = h('button', { class: 'link-chico', type: 'button', text: 'Quitar' });
      menos.addEventListener('click', function () { it.cantidad = Math.max(1, it.cantidad - 1); cambio(); });
      mas.addEventListener('click', function () { it.cantidad = Math.min(99, it.cantidad + 1); cambio(); });
      quitar.addEventListener('click', function () { pedido.items.splice(i, 1); if (!pedido.items.length) pedido.codigo = null; cambio(); });
      c.appendChild(h('div', { class: 'item' }, [
        h('div', { class: 'item-top' }, [
          h('span', {}, [p.nombre, det ? h('small', { text: det }) : null, it.nota ? h('small', { text: 'Nota: ' + it.nota }) : null]),
          h('span', { text: COP.format(precioDe(p, it.material) * it.cantidad) })
        ]),
        h('div', { class: 'cant' }, [menos, h('output', { text: String(it.cantidad) }), mas, quitar])
      ]));
    });
    c.appendChild(h('div', { class: 'total' }, [h('span', { text: 'Total estimado' }), h('span', { text: COP.format(total()) })]));
    c.appendChild(h('p', { class: 'aclara', text: 'Te confirmamos el precio final y el tiempo de entrega por WhatsApp.' }));
    var error = h('p', { class: 'aclara falta', role: 'alert', text: '' }), botonWA = null;
    function campo(clave, rotulo, ejemplo) {
      var i = h('input', { id: 'dpe-' + clave, type: 'text', maxlength: '60', placeholder: ejemplo });
      i.value = cliente[clave];
      i.addEventListener('input', function () { cliente[clave] = i.value; error.textContent = ''; if (botonWA) botonWA.href = enlaceWA(mensaje()); });
      return h('div', { class: 'campo' }, [h('label', { for: 'dpe-' + clave, text: rotulo }), i]);
    }
    c.appendChild(h('div', { class: 'datos' }, [campo('nombre', 'Nombre', ''), campo('apellido', 'Apellido', ''), campo('lugar', 'Barrio o ciudad (opcional)', '')]));
    c.appendChild(error);
    var enlace = cfg.whatsapp ? enlaceWA(mensaje()) : null;
    if (enlace && enlace.length > 1900) {
      c.appendChild(h('p', { class: 'aclara', text: 'Tu pedido es muy largo para un solo mensaje. Quita algunas piezas y envíalas en otro pedido.' }));
    } else if (enlace) {
      botonWA = h('a', { class: 'btn', href: enlace, target: '_blank', rel: 'noopener noreferrer', text: 'Enviar pedido por WhatsApp' });
      botonWA.addEventListener('click', function (e) {
        var falta = !cliente.nombre.trim() ? 'nombre' : !cliente.apellido.trim() ? 'apellido' : '';
        if (falta) { e.preventDefault(); error.textContent = 'Escribe tu ' + falta + ' para saber de quién es el pedido.'; $('#dpe-' + falta).focus(); return; }
        botonWA.href = enlaceWA(mensaje());
        if (botonWA.href.length > 1900) { e.preventDefault(); error.textContent = 'Tu pedido es muy largo para un solo mensaje. Quita algunas piezas y envíalas en otro pedido.'; }
      });
      c.appendChild(botonWA);
    } else {
      c.appendChild(h('p', { class: 'aclara', text: 'El envío por WhatsApp no está disponible en este momento.' }));
    }
    var seguir2 = h('button', { class: 'btn btn-ghost', type: 'button', text: 'Seguir viendo el catálogo' });
    var vaciarBtn = h('button', { class: 'link-chico', type: 'button', text: 'Vaciar pedido' });
    seguir2.addEventListener('click', function () { cerrar(dlg); });
    vaciarBtn.addEventListener('click', function () {
      if (window.confirm('¿Vaciar el pedido?')) { pedido = { codigo: null, items: [] }; guardarPedido(); actualizarFab(); cerrar(dlg); }
    });
    c.appendChild(h('div', { class: 'fila' }, [seguir2, vaciarBtn]));
  }
  function cambio() { guardarPedido(); actualizarFab(); renderPedido(); }

  /* ---------- videos ---------- */
  function videoDe(url) {
    var u, m, host;
    try { u = new URL(url); } catch (e) { return null; }
    if (u.protocol !== 'https:') return null;
    host = u.hostname.replace(/^www\./, '');
    if (host === 'instagram.com' && (m = u.pathname.match(/^\/(p|reel|reels)\/([A-Za-z0-9_-]{5,20})\/?$/)))
      return { red: 'Instagram', src: 'https://www.instagram.com/' + (m[1] === 'reels' ? 'reel' : m[1]) + '/' + m[2] + '/embed' };
    if (host === 'tiktok.com' && (m = u.pathname.match(/^\/@[A-Za-z0-9._]{1,40}\/video\/(\d{8,25})\/?$/)))
      return { red: 'TikTok', src: 'https://www.tiktok.com/embed/v2/' + m[1] };
    var yt = null;
    if ((host === 'youtube.com' || host === 'm.youtube.com') && u.pathname === '/watch') yt = u.searchParams.get('v');
    else if ((host === 'youtube.com' || host === 'm.youtube.com') && (m = u.pathname.match(/^\/shorts\/([\w-]{11})\/?$/))) yt = m[1];
    else if (host === 'youtu.be' && (m = u.pathname.match(/^\/([\w-]{11})\/?$/))) yt = m[1];
    if (yt && /^[\w-]{11}$/.test(yt)) return { red: 'YouTube', src: 'https://www.youtube-nocookie.com/embed/' + yt };
    return null;
  }
  function fachada(v) {
    var caja = h('div', { class: 'video' }), t = v.titulo || 'video de ' + v.d.red;
    var b = h('button', { class: 'fachada', type: 'button', 'aria-label': 'Reproducir ' + t }, [
      h('span', { class: 'play', text: '▶', 'aria-hidden': 'true' }),
      h('span', { text: v.titulo || 'Reproducir video' }),
      h('small', { text: 'Se carga desde ' + v.d.red })
    ]);
    b.addEventListener('click', function () {
      vaciar(caja);
      caja.appendChild(h('iframe', {
        src: v.d.src, title: t, loading: 'lazy', referrerpolicy: 'no-referrer', allowfullscreen: true,
        allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
        sandbox: 'allow-scripts allow-same-origin allow-popups allow-presentation'
      }));
    });
    caja.appendChild(b);
    return caja;
  }
  function renderVideos() {
    var cont = $('#lista-videos'), vistos = 0;
    vaciar(cont);
    cfg.videos.forEach(function (v) {
      var d = videoDe(v.url);
      if (d) { cont.appendChild(fachada({ d: d, titulo: v.titulo })); vistos++; }
    });
    $('#videos').hidden = $('#nav-videos').hidden = !vistos;
    if (!vistos) cont.appendChild(h('p', { class: 'lead', text: 'Muy pronto subiremos videos aquí. Mientras tanto, míralos en nuestras redes.' }));
  }

  /* ---------- enlaces y arranque ---------- */
  function enlace(sel, href, txt) {
    var a = $(sel);
    if (!a) return;
    if (href) { a.href = href; if (txt) a.textContent = txt; a.hidden = false; } else a.hidden = true;
  }
  function aplicarConfig() {
    var wa = cfg.whatsapp ? enlaceWA('Hola Molde Vivo, quiero hacer una consulta.') : null;
    if (wa) { $('#wa-hero').href = wa; $('#wa-hero').target = '_blank'; $('#wa-hero').rel = 'noopener noreferrer'; $('#con-wa').href = wa; }
    else { $('#wa-hero').hidden = true; $('#con-wa').hidden = true; }
    if (cfg.whatsapp) $('#idea-wa').href = enlaceWA('Hola Molde Vivo, tengo una idea para imprimir en 3D. Te cuento: ');
    else $('#idea-wa').hidden = true;
    enlace('#vid-ig', cfg.instagram, 'Ver en Instagram'); enlace('#vid-tt', cfg.tiktok, 'Ver en TikTok'); enlace('#vid-yt', cfg.youtube, 'Ver en YouTube');
    enlace('#con-ig', cfg.instagram, 'Instagram'); enlace('#con-tt', cfg.tiktok, 'TikTok'); enlace('#con-yt', cfg.youtube, 'YouTube');
    renderVideos();
  }
  function cargarJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error(url); return r.json(); }).catch(function () { return null; });
  }
  function iniciar() {
    Promise.all([cargarJSON('datos/config.json'), cargarJSON('datos/catalogo.json')]).then(function (r) {
      limpiarConfig(r[0]); aplicarConfig();
      var lista = r[1] && Array.isArray(r[1].productos) ? r[1].productos.slice(0, 200) : null;
      if (!lista) { var g = $('#grilla'); vaciar(g); g.appendChild(h('p', { class: 'estado', text: 'No pudimos cargar el catálogo. Escríbenos por WhatsApp y te lo enviamos.' })); return; }
      productos = lista.map(limpiarProducto).filter(Boolean);
      canonizar(productos);
      productos.sort(function (a, b) { return rango(a.categoria) - rango(b.categoria); });
      productos.forEach(function (p) { porId[p.id] = p; });
      $('#aviso-ejemplo').hidden = !productos.some(function (p) { return p.ejemplo; });
      cargarPedido(); actualizarFab(); portada(); renderCirculos(); renderFiltros(); renderGrilla(); aplicarHash();
      if (!productos.length) { vaciar($('#grilla')); $('#grilla').appendChild(h('p', { class: 'estado', text: 'Pronto tendremos productos aquí.' })); }
    });
  }

  ['#dlg-producto', '#dlg-pedido'].forEach(function (s) {
    var d = $(s);
    d.addEventListener('click', function (e) { if (e.target === d) cerrar(d); });
  });
  $('#dlg-producto').addEventListener('close', function () { vaciar($('#dp-cuerpo')); fijarHash(hashCategoria()); });
  window.addEventListener('hashchange', aplicarHash);
  $('#buscar').addEventListener('input', function () { busqueda = this.value; renderGrilla(); });
  window.addEventListener('resize', function () { if (productos.length && columnas() !== nCols) renderGrilla(); });
  $('#fab').addEventListener('click', function () { renderPedido(); abrir($('#dlg-pedido')); });
  iniciar();
})();
