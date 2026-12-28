import type { JourneyProgressRepository, JourneyProgressState } from "./types";
import { registrarUmaVez } from "@/lib/uso";

const STORAGE_KEY = "fc-bible-journey-progress-v1";
const emptyState = (): JourneyProgressState => ({ version: 1, chapters: {} });
const keyFor = (bookSlug: string, chapter: number) => `${bookSlug}:${chapter}`;

function read(): JourneyProgressState {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null") || emptyState(); }
  catch { return emptyState(); }
}

function write(state: JourneyProgressState) { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }

export const journeyProgressRepository: JourneyProgressRepository = {
  getState: read,
  openChapter(bookSlug, chapter) {
    const state = read(); const key = keyFor(bookSlug, chapter);
    state.lastLocation = { bookSlug, chapter };
    state.chapters[key] = { ...state.chapters[key], lastOpenedAt: new Date().toISOString() };
    write(state);
  },
  setCompleted(bookSlug, chapter, completed) {
    const state = read(); const key = keyFor(bookSlug, chapter);
    const jaEstava = Boolean(state.chapters[key]?.completed);
    state.chapters[key] = { ...state.chapters[key], completed, completedAt: completed ? new Date().toISOString() : undefined };
    write(state);
    // Capítulo em que a pessoa está pode ir (livro:capítulo); nada do conteúdo.
    // Desmarcar e marcar de novo não conta outra vez (1 por capítulo a cada 24 h).
    if (completed && !jaEstava) registrarUmaVez(`cap:${key}`, "capitulo_concluido", 24 * 3_600_000, { detalhe: `${bookSlug}:${chapter}` });
  },
  saveNote(bookSlug, chapter, note) {
    const state = read(); const key = keyFor(bookSlug, chapter);
    state.chapters[key] = { ...state.chapters[key], note };
    write(state);
    // A anotação é salva a cada tecla: conta no máximo 1 por capítulo a cada 30 min. O texto nunca sai do aparelho.
    if (note.trim()) registrarUmaVez(`nota:${key}`, "anotacao_salva", 30 * 60_000);
  },
};

export const journeyProgressForBook = (state: JourneyProgressState, bookSlug: string, chapterCount: number) => {
  const completed = Array.from({ length: chapterCount }, (_, index) => state.chapters[keyFor(bookSlug, index + 1)]?.completed).filter(Boolean).length;
  return { completed, total: chapterCount, percentage: Math.round((completed / chapterCount) * 100) };
};
