// Une los datos de estudio de dos dispositivos sin perder nada.
// Se usa en el navegador y en la función /api/sync, así que no depende del DOM.
//
// - progress: por pregunta gana la versión más reciente (última respuesta o última marca).
// - favorites: cada alta o baja lleva fecha (favoriteChanges); gana el cambio más reciente.
// - notes: por pregunta gana la más reciente; un borrado (noteDeletions) gana si es posterior.
// - examScopes (recortes del temario): por tema gana el cambio más reciente.
// - confidence («¿segura o dudando?»): por pregunta gana la respuesta más reciente.
// - planChecks (tareas del plan): por día y tarea gana la marca o desmarca más reciente.
// - examHistory (simulacros hechos): se juntan los de los dos dispositivos; un borrado
//   (examHistoryDeleted) gana siempre.
// - reviewHistory (tests de repaso hechos, aparte de los simulacros): igual que examHistory,
//   con sus propios borrados (reviewHistoryDeleted).
// - realExamHistory (intentos de exámenes reales): igual, con realExamHistoryDeleted.
// - progressReset («Empezar de nuevo»): { at, changedAt }. Gana el de changedAt mayor y se
//   descarta todo lo estudiado hasta «at» (progreso, confianza, plan, simulacros, repasos y
//   exámenes reales), venga de donde venga. Aclaraciones, favoritas y temario se conservan.
//   Restaurar una copia anterior lo anula con { at: 0, changedAt: ahora }.
// - El tema claro/oscuro es de cada dispositivo y no se sincroniza.

import { mergeConfidence } from "./confidence.js";

const isObject = value => !!value && typeof value === "object" && !Array.isArray(value);

// Momento de la última modificación de una pregunta.
const progressStamp = entry => Math.max(Number(entry?.actualizadoEn) || 0, Number(entry?.ultimaVezVista) || 0);

function mergeProgress(a = {}, b = {}) {
 const merged = { ...a };
 Object.entries(b).forEach(([id, entry]) => {
  const current = merged[id];
  if (!current) { merged[id] = entry; return; }
  const diff = progressStamp(entry) - progressStamp(current);
  if (diff > 0 || (diff === 0 && (entry.vecesVista ?? 0) > (current.vecesVista ?? 0))) merged[id] = entry;
 });
 return merged;
}

// Cambios de favoritos: los que no tienen fecha (datos antiguos) cuentan como altas muy viejas.
function favoriteState(data) {
 const state = {};
 (Array.isArray(data?.favorites) ? data.favorites : []).forEach(id => { state[id] = { on: true, at: 0 }; });
 Object.entries(isObject(data?.favoriteChanges) ? data.favoriteChanges : {}).forEach(([id, change]) => {
  if (isObject(change) && (Number(change.at) || 0) >= (state[id]?.at ?? -1)) state[id] = { on: !!change.on, at: Number(change.at) || 0 };
 });
 return state;
}

function mergeFavorites(a, b) {
 const left = favoriteState(a);
 const right = favoriteState(b);
 const changes = { ...left };
 Object.entries(right).forEach(([id, change]) => {
  if (!changes[id] || change.at > changes[id].at || (change.at === changes[id].at && change.on)) changes[id] = change;
 });
 const favorites = Object.entries(changes).filter(([, change]) => change.on).map(([id]) => id);
 // solo se guardan las fechas que hacen falta para resolver conflictos
 const favoriteChanges = Object.fromEntries(Object.entries(changes).filter(([, change]) => change.at > 0));
 return { favorites, favoriteChanges };
}

function mergeNotes(a, b) {
 const notes = { ...(isObject(a?.notes) ? a.notes : {}) };
 Object.entries(isObject(b?.notes) ? b.notes : {}).forEach(([id, note]) => {
  if (!notes[id] || (note?.updatedAt ?? 0) > (notes[id].updatedAt ?? 0)) notes[id] = note;
 });
 const noteDeletions = { ...(isObject(a?.noteDeletions) ? a.noteDeletions : {}) };
 Object.entries(isObject(b?.noteDeletions) ? b.noteDeletions : {}).forEach(([id, at]) => {
  noteDeletions[id] = Math.max(Number(noteDeletions[id]) || 0, Number(at) || 0);
 });
 Object.entries(noteDeletions).forEach(([id, at]) => {
  if (notes[id] && (notes[id].updatedAt ?? 0) <= at) delete notes[id];
  else if (notes[id]) delete noteDeletions[id];
 });
 return { notes, noteDeletions };
}

function mergeScopes(a, b) {
 const scopes = { ...(isObject(a?.examScopes) ? a.examScopes : {}) };
 Object.entries(isObject(b?.examScopes) ? b.examScopes : {}).forEach(([topicId, change]) => {
  if (isObject(change) && (!isObject(scopes[topicId]) || (Number(change.at) || 0) > (Number(scopes[topicId].at) || 0))) scopes[topicId] = change;
 });
 return scopes;
}

// { "2026-10-16": { tarea: [hecha, fecha] } }
function mergePlanChecks(a, b) {
 const checks = { ...(isObject(a?.planChecks) ? a.planChecks : {}) };
 Object.entries(isObject(b?.planChecks) ? b.planChecks : {}).forEach(([day, ids]) => {
  if (!isObject(ids)) return;
  const current = { ...(isObject(checks[day]) ? checks[day] : {}) };
  Object.entries(ids).forEach(([task, change]) => {
   if (Array.isArray(change) && (!Array.isArray(current[task]) || (Number(change[1]) || 0) > (Number(current[task][1]) || 0))) current[task] = change;
  });
  checks[day] = current;
 });
 return checks;
}

export const EXAM_HISTORY_MAX = 40;
export const REVIEW_HISTORY_MAX = 60;
export const REAL_EXAM_HISTORY_MAX = 30;
function mergeHistory(a, b, listKey, deletedKey, max) {
 const deleted = { ...(isObject(a?.[deletedKey]) ? a[deletedKey] : {}), ...(isObject(b?.[deletedKey]) ? b[deletedKey] : {}) };
 const byId = new Map();
 [...(Array.isArray(a?.[listKey]) ? a[listKey] : []), ...(Array.isArray(b?.[listKey]) ? b[listKey] : [])].forEach((entry) => {
  if (isObject(entry) && entry.id != null && !deleted[entry.id] && !byId.has(entry.id)) byId.set(entry.id, entry);
 });
 const list = [...byId.values()].sort((x, y) => (Number(y.endedAt) || 0) - (Number(x.endedAt) || 0)).slice(0, max);
 return { [listKey]: list, [deletedKey]: deleted };
}
const mergeExamHistory = (a, b) => mergeHistory(a, b, "examHistory", "examHistoryDeleted", EXAM_HISTORY_MAX);

// Datos que viajan a la nube (sin preferencias propias del dispositivo).
export function syncPayload(data) {
 const { theme, ...rest } = isObject(data) ? data : {};
 return rest;
}

const resetOf = data => isObject(data?.progressReset)
 ? { at: Number(data.progressReset.at) || 0, changedAt: Number(data.progressReset.changedAt) || 0 } : null;
const sameReset = (x, y) => (x?.at ?? 0) === (y?.at ?? 0) && (x?.changedAt ?? 0) === (y?.changedAt ?? 0);

function pickReset(a, b) {
 const x = resetOf(a), y = resetOf(b);
 if (!x) return y;
 if (!y) return x;
 return y.changedAt > x.changedAt ? y : x;
}

const after = (object, stamp, at) => Object.fromEntries(Object.entries(isObject(object) ? object : {}).filter(([, entry]) => stamp(entry) > at));

// Quita lo estudiado antes del reinicio.
function applyReset(data, reset) {
 const at = reset?.at ?? 0;
 if (!at) return data;
 const newer = list => (Array.isArray(list) ? list : []).filter(entry => (Number(entry?.endedAt) || 0) > at);
 return {
  ...data,
  progress: after(data.progress, progressStamp, at),
  confidence: after(data.confidence, entry => Number(entry?.[2]) || 0, at),
  planChecks: Object.fromEntries(Object.entries(data.planChecks ?? {})
   .map(([day, tasks]) => [day, after(tasks, change => Number(change?.[1]) || 0, at)])
   .filter(([, tasks]) => Object.keys(tasks).length)),
  examHistory: newer(data.examHistory),
  reviewHistory: newer(data.reviewHistory),
  realExamHistory: newer(data.realExamHistory),
 };
}

export function mergeUserData(a, b) {
 const left = syncPayload(a);
 const right = syncPayload(b);
 const reset = pickReset(left, right);
 // contadores antiguos: solo cuentan los del lado que ya conoce el último reinicio
 const counted = [left, right].filter(side => !reset || sameReset(resetOf(side), reset));
 const counters = Object.fromEntries(["tests", "answered", "correct", "incorrect", "streak"].map(key => [key, Math.max(0, ...counted.map(side => Number(side[key]) || 0))]));
 return applyReset({
  ...right,
  ...left,
  ...counters,
  progress: mergeProgress(isObject(left.progress) ? left.progress : {}, isObject(right.progress) ? right.progress : {}),
  ...mergeFavorites(left, right),
  ...mergeNotes(left, right),
  examScopes: mergeScopes(left, right),
  confidence: mergeConfidence(isObject(left.confidence) ? left.confidence : {}, isObject(right.confidence) ? right.confidence : {}),
  planChecks: mergePlanChecks(left, right),
  // repetidas cuyo progreso ya se trasladó (para no sumarlo dos veces): gana la fecha mayor
  migratedAliases: Object.fromEntries([...new Set([...Object.keys(isObject(left.migratedAliases) ? left.migratedAliases : {}), ...Object.keys(isObject(right.migratedAliases) ? right.migratedAliases : {})])].map(id => [id, Math.max(Number(left.migratedAliases?.[id]) || 0, Number(right.migratedAliases?.[id]) || 0)])),
  ...mergeExamHistory(left, right),
  ...mergeHistory(left, right, "reviewHistory", "reviewHistoryDeleted", REVIEW_HISTORY_MAX),
  ...mergeHistory(left, right, "realExamHistory", "realExamHistoryDeleted", REAL_EXAM_HISTORY_MAX),
  ...(reset ? { progressReset: reset } : {}),
 }, reset);
}

// Comparación estable para saber si hay algo nuevo que subir o que aplicar.
// Se normaliza antes (unir con nada rellena los campos que falten) para que la nube y el
// dispositivo den la misma huella cuando tienen lo mismo.
export function syncSignature(data) {
 const payload = mergeUserData(data, {});
 const sortKeys = value => Array.isArray(value) ? value.map(sortKeys)
  : isObject(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sortKeys(value[key])]))
  : value;
 const normalized = sortKeys({ ...payload, favorites: [...(payload.favorites ?? [])].sort() });
 return JSON.stringify(normalized);
}

// Huella corta de los datos (para saber si hay cambios sin guardar una segunda copia completa,
// que en el navegador del iPhone/iPad ocupaba tanto como el propio progreso).
export function syncFingerprint(data) {
 const text = syncSignature(data);
 let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
 for (let i = 0; i < text.length; i++) {
  const c = text.charCodeAt(i);
  h1 = Math.imul(h1 ^ c, 2654435761);
  h2 = Math.imul(h2 ^ c, 1597334677);
 }
 h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
 h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
 return `${text.length.toString(36)}-${(h2 >>> 0).toString(36)}${(h1 >>> 0).toString(36)}`;
}
