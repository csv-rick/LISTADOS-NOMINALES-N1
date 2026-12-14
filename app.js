"use strict";

const MAXIMO_ARCHIVOS = 4;
const MINIMO_ARCHIVOS = 2;
const PREFIJO_ENCABEZADO = "Estado|Jurisdiccion|Municipio|Localidad|";
const MESES = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

const entrada = document.getElementById("entrada");
const zona = document.getElementById("zona");
const lista = document.getElementById("lista");
const botonUnir = document.getElementById("unir");
const botonLimpiar = document.getElementById("limpiar");
const enlaceDescarga = document.getElementById("descargar");
const mensaje = document.getElementById("mensaje");

let archivos = [];      // [{ archivo: File, registros: number|null }]
let urlDescarga = null;

/* ---------- Lectura y validación (equivalente a leer_listado) ---------- */

function decodificar(buffer) {
  try {
    // fatal: lanza error si no es UTF-8 válido; quita el BOM automáticamente.
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("windows-1252").decode(buffer);
  }
}

function separarEncabezado(contenido, nombre) {
  const salto = /\r\n|\r|\n/g;
  let inicio = 0;
  while (inicio < contenido.length) {
    salto.lastIndex = inicio;
    const m = salto.exec(contenido);
    const finLinea = m ? m.index : contenido.length;
    const finConSalto = m ? m.index + m[0].length : contenido.length;
    const linea = contenido.slice(inicio, finLinea);
    if (linea.startsWith(PREFIJO_ENCABEZADO)) {
      return {
        encabezado: contenido.slice(0, finConSalto),
        columnas: linea.split("|"),
        registros: contenido.slice(finConSalto),
      };
    }
    inicio = finConSalto;
  }
  throw new Error(`${nombre}: no se encontró el encabezado de columnas N1.`);
}

// Recorre los registros como csv.reader(delimiter="|", strict=True) y cuenta filas.
function contarRegistros(texto, totalColumnas, nombre) {
  const INICIO = 0, SIN_COMILLAS = 1, EN_COMILLAS = 2, COMILLA = 3;
  let estado = INICIO;
  let separadores = 0;
  let filaIniciada = false;
  let cantidad = 0;

  const cerrarFila = () => {
    if (filaIniciada) {
      const campos = separadores + 1;
      if (campos !== totalColumnas) {
        throw new Error(
          `${nombre}: registro ${cantidad + 1} tiene ${campos} campos ` +
          `y el encabezado tiene ${totalColumnas}.`
        );
      }
      cantidad++;
    }
    separadores = 0;
    filaIniciada = false;
    estado = INICIO;
  };
  const invalido = () => new Error(`${nombre}: CSV inválido en el registro ${cantidad + 1}.`);

  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    const esSalto = c === "\n" || c === "\r";
    if (esSalto && estado !== EN_COMILLAS) {
      if (c === "\r" && texto[i + 1] === "\n") i++;
      cerrarFila();
      continue;
    }
    switch (estado) {
      case INICIO:
        filaIniciada = true;
        if (c === '"') estado = EN_COMILLAS;
        else if (c === "|") separadores++;
        else estado = SIN_COMILLAS;
        break;
      case SIN_COMILLAS:
        if (c === "|") { separadores++; estado = INICIO; }
        break;
      case EN_COMILLAS:
        if (c === '"') estado = COMILLA;
        break;
      case COMILLA:
        if (c === '"') estado = EN_COMILLAS;
        else if (c === "|") { separadores++; estado = INICIO; }
        else throw invalido();
        break;
    }
  }
  if (estado === EN_COMILLAS) throw invalido();
  cerrarFila();
  return cantidad;
}

async function leerListado(archivo) {
  const contenido = decodificar(await archivo.arrayBuffer());
  const { encabezado, columnas, registros } = separarEncabezado(contenido, archivo.name);
  const cantidad = contarRegistros(registros, columnas.length, archivo.name);
  return { encabezado, columnas, registros, cantidad };
}

/* ---------- Unión (equivalente a unir_listados) ---------- */

async function unirListados(lista) {
  if (lista.length < MINIMO_ARCHIVOS) throw new Error("Agregue al menos dos archivos.");
  if (lista.length > MAXIMO_ARCHIVOS) throw new Error(`Solo se permiten ${MAXIMO_ARCHIVOS} archivos.`);

  const bloques = [];
  const conteos = [];
  let columnasBase = null;
  let total = 0;

  for (const [indice, archivo] of lista.entries()) {
    const { encabezado, columnas, registros, cantidad } = await leerListado(archivo);
    if (indice === 0) {
      columnasBase = columnas;
      bloques.push(encabezado);
    } else if (columnas.length !== columnasBase.length || columnas.some((c, j) => c !== columnasBase[j])) {
      throw new Error(`${archivo.name}: las columnas o su orden difieren del primer archivo.`);
    }
    if (registros) bloques.push(registros);
    conteos.push(cantidad);
    total += cantidad;
  }

  const partes = ["﻿"]; // UTF-8 con BOM, como utf-8-sig
  bloques.forEach((bloque, i) => {
    if (i && !/[\r\n]$/.test(bloques[i - 1])) partes.push("\r\n");
    partes.push(bloque);
  });

  const ahora = new Date();
  const d = (n) => String(n).padStart(2, "0");
  const nombre =
    `N1_unido_${MESES[ahora.getMonth()]}_` +
    `${ahora.getFullYear()}-${d(ahora.getMonth() + 1)}-${d(ahora.getDate())}_` +
    `${d(ahora.getHours())}-${d(ahora.getMinutes())}-${d(ahora.getSeconds())}.csv`;

  return {
    blob: new Blob(partes, { type: "text/csv;charset=utf-8" }),
    nombre,
    total,
    conteos,
  };
}

/* ---------- Interfaz ---------- */

function formatearTamano(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function mostrarMensaje(texto, esError = false) {
  mensaje.textContent = texto;
  mensaje.classList.toggle("error", esError);
  mensaje.hidden = !texto;
}

function invalidarResultado() {
  if (urlDescarga) URL.revokeObjectURL(urlDescarga);
  urlDescarga = null;
  enlaceDescarga.hidden = true;
  enlaceDescarga.removeAttribute("href");
  archivos.forEach((a) => { a.registros = null; });
}

function crearBoton(texto, deshabilitado, accion) {
  const b = document.createElement("button");
  b.type = "button";
  b.textContent = texto;
  b.disabled = deshabilitado;
  b.addEventListener("click", accion);
  return b;
}

function renderizar() {
  lista.replaceChildren();
  const tabla = lista.parentElement;
  tabla.querySelector("tfoot")?.remove();

  if (!archivos.length) {
    const fila = lista.insertRow();
    fila.className = "vacio";
    const celda = fila.insertCell();
    celda.colSpan = 5;
    celda.textContent = "No hay archivos seleccionados.";
  }

  archivos.forEach((item, i) => {
    const fila = lista.insertRow();
    fila.insertCell().textContent = i + 1;
    fila.insertCell().textContent = item.archivo.name;
    const tam = fila.insertCell();
    tam.className = "col-der";
    tam.textContent = formatearTamano(item.archivo.size);
    const reg = fila.insertCell();
    reg.className = "col-der";
    reg.textContent = item.registros === null ? "—" : item.registros.toLocaleString("es-MX");
    const acc = fila.insertCell();
    acc.append(
      crearBoton("Subir", i === 0, () => mover(i, -1)),
      crearBoton("Bajar", i === archivos.length - 1, () => mover(i, 1)),
      crearBoton("Quitar", false, () => quitar(i)),
    );
  });

  if (archivos.length && archivos.every((a) => a.registros !== null)) {
    const pie = tabla.createTFoot();
    const fila = pie.insertRow();
    const etiqueta = fila.insertCell();
    etiqueta.colSpan = 3;
    etiqueta.textContent = "Total";
    const total = fila.insertCell();
    total.className = "col-der";
    total.textContent = archivos.reduce((s, a) => s + a.registros, 0).toLocaleString("es-MX");
    fila.insertCell();
  }

  const lleno = archivos.length >= MAXIMO_ARCHIVOS;
  zona.classList.toggle("bloqueada", lleno);
  entrada.disabled = lleno;
  botonUnir.disabled = archivos.length < MINIMO_ARCHIVOS;
  botonLimpiar.disabled = !archivos.length;
}

function agregar(nuevos) {
  invalidarResultado();
  const avisos = [];
  for (const archivo of nuevos) {
    if (!/\.csv$/i.test(archivo.name)) {
      avisos.push(`${archivo.name}: no es un archivo .csv.`);
      continue;
    }
    const repetido = archivos.some(
      (a) => a.archivo.name === archivo.name &&
             a.archivo.size === archivo.size &&
             a.archivo.lastModified === archivo.lastModified
    );
    if (repetido) {
      avisos.push(`${archivo.name}: ya está en la lista.`);
      continue;
    }
    if (archivos.length >= MAXIMO_ARCHIVOS) {
      avisos.push(`${archivo.name}: se alcanzó el máximo de ${MAXIMO_ARCHIVOS} archivos.`);
      continue;
    }
    archivos.push({ archivo, registros: null });
  }
  mostrarMensaje(avisos.join("\n"), avisos.length > 0);
  renderizar();
}

function mover(i, paso) {
  invalidarResultado();
  const j = i + paso;
  [archivos[i], archivos[j]] = [archivos[j], archivos[i]];
  mostrarMensaje("");
  renderizar();
}

function quitar(i) {
  invalidarResultado();
  archivos.splice(i, 1);
  mostrarMensaje("");
  renderizar();
}

entrada.addEventListener("change", () => {
  agregar([...entrada.files]);
  entrada.value = "";
});

["dragenter", "dragover"].forEach((tipo) =>
  zona.addEventListener(tipo, (e) => {
    e.preventDefault();
    if (archivos.length < MAXIMO_ARCHIVOS) zona.classList.add("activa");
  })
);
["dragleave", "drop"].forEach((tipo) =>
  zona.addEventListener(tipo, (e) => {
    e.preventDefault();
    zona.classList.remove("activa");
  })
);
zona.addEventListener("drop", (e) => {
  if (archivos.length < MAXIMO_ARCHIVOS) agregar([...e.dataTransfer.files]);
});
zona.addEventListener("click", (e) => {
  if (archivos.length >= MAXIMO_ARCHIVOS) e.preventDefault();
});

botonLimpiar.addEventListener("click", () => {
  invalidarResultado();
  archivos = [];
  mostrarMensaje("");
  renderizar();
});

botonUnir.addEventListener("click", async () => {
  invalidarResultado();
  botonUnir.disabled = true;
  mostrarMensaje("Procesando…");
  try {
    const { blob, nombre, total, conteos } = await unirListados(archivos.map((a) => a.archivo));
    conteos.forEach((c, i) => { archivos[i].registros = c; });
    urlDescarga = URL.createObjectURL(blob);
    enlaceDescarga.href = urlDescarga;
    enlaceDescarga.download = nombre;
    enlaceDescarga.textContent = `Descargar ${nombre}`;
    enlaceDescarga.hidden = false;
    mostrarMensaje(`Unión completada.\nTotal: ${total.toLocaleString("es-MX")} registros.`);
  } catch (error) {
    mostrarMensaje(`Error: ${error.message}`, true);
  } finally {
    renderizar();
  }
});

renderizar();
