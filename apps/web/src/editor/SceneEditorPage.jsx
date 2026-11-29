// The centre column for one scene: title, meta line, formatting toolbar and the CodeMirror editor, with the
// autosave / conflict / offline behaviour of save-controller.js. The buffer is the scene body only.
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap, placeholder } from '@codemirror/view';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { postJson, useApi } from '../api.js';
import { mergeFindings } from '../findings/merge.js';
import { createGrammarController } from '../grammar/grammar-controller.js';
import { createStyleController } from '../grammar/style-controller.js';
import { styleFingerprint } from '../style/model.js';
import { Link } from '../router.jsx';
import { Dialog } from '../shell/Dialog.jsx';
import { SaveStatus } from '../shell/SaveStatus.jsx';
import { abilities } from '../collab/model.js';
import { PresenceNote, usePresence } from '../collab/Presence.jsx';
import { useModule } from '../prefs/PrefsContext.jsx';
import { useSession } from '../shared/session.jsx';
import { SuggestionDialog } from '../suggestions/RailSuggestions.jsx';
import { useInlineSuggestions } from '../suggestions/useInlineSuggestions.js';
import { useSuggestionActions } from '../suggestions/useSuggestionActions.jsx';
import { useWrites } from '../shell/writes.jsx';
import { bookUrl, send, slugify } from '../structure/helpers.js';
import { useAi } from '../ai/AiContext.jsx';
import { bookRelative } from '../ai/model.js';
import { useFocus } from '../writing/FocusContext.jsx';
import { registryKeymap } from '../shortcuts/editor-keymap.js';
import { useShortcuts } from '../shortcuts/ShortcutsContext.jsx';
import { ReferenceAside, ReferenceLayout } from '../writing/reference/ReferencePanel.jsx';
import { SceneHeader } from '../writing/reference/SceneHeader.jsx';
import { sceneLocation, sceneWhere, totalsText, wordTotals } from '../writing/reference/model.js';
import { sceneNoteList } from '../writing/scene-context.js';
import { WritingStrip } from '../writing/WritingStrip.jsx';
import { useWriting } from '../writing/WritingContext.jsx';
import { useEditorBridge } from './bridge.jsx';
import { caretLine, detectLineEnding, loadBuffer, normaliseLineEndings, normalisePreview, serialise } from './buffer.js';
import { authorNote, bold, insertLink, italic, sceneBreak } from './commands.js';
import { ConflictPanel } from './ConflictPanel.jsx';
import { StalePanel } from './StalePanel.jsx';
import { setSuggestionMarks, suggestionMarks } from './suggestion-marks.js';
import { continuityMarks, setContinuityMarks } from './continuity-marks.js';
import { applyFinding, findingMarks, setFindings } from './finding-marks.js';
import { createDraftStore, draftKey } from './draft-store.js';
import { RESTORED_NOTICE, decideRestore, getOfflineQueue } from './offline-queue.js';
import { decoratedMarkdown, marksExtension, setMarks } from './extensions.js';
import { focusExtensions } from './focus-extensions.js';
import { LinkPicker } from './LinkPicker.jsx';
import { nameIndex } from './names.js';
import { ACCEPT, uploadAttachment } from '../notes/upload.js';
import { CheckDialog } from '../suggestions/CheckReport.jsx';
import { checkRequest, explainSuggestionFailure } from '../suggestions/model.js';
import { flushOnLeave } from '../receipts/model.js';
import { createSaveController, draftOffer } from './save-controller.js';
import { EditorToolbar } from './Toolbar.jsx';
import { countWords, describeCount, selectionWords } from './wordcount.js';

const MARKS_KEY = 'storyforge.showMarks';

/** The "Show Markdown marks" choice, remembered per user in localStorage (every access guarded). */
const readShowMarks = () => {
  try {
    return globalThis.localStorage?.getItem(MARKS_KEY) !== 'false';
  } catch {
    return true;
  }
};
const writeShowMarks = (show) => {
  try {
    globalThis.localStorage?.setItem(MARKS_KEY, String(show));
  } catch {
    // not remembered; the toggle still works for this visit
  }
};

const INLINE_KEY = 'storyforge.showInlineSuggestions';

/** The "Suggestions: N" inline choice, remembered per viewer in localStorage (every access guarded). */
const readShowInline = () => {
  try {
    return globalThis.localStorage?.getItem(INLINE_KEY) !== 'false';
  } catch {
    return true;
  }
};
const writeShowInline = (show) => {
  try {
    globalThis.localStorage?.setItem(INLINE_KEY, String(show));
  } catch {
    // not remembered; the toggle still works for this visit
  }
};

const formatTime = (iso) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** @param {{ title: string, children: import('react').ReactNode, onClose: () => void, actions: import('react').ReactNode }} props */
function InfoDialog({ title, children, onClose, actions }) {
  return (
    <Dialog label={title} onClose={onClose}>
      <h2>{title}</h2>
      {children}
      <div className="dialog-actions">{actions}</div>
    </Dialog>
  );
}

/**
 * @param {{ book: any, scene: any, chapterLabel?: string | null, objects?: any[] | null, footerExtra?: import('react').ReactNode,
 *   onStructureChanged?: (info?: any) => void, resource?: { url: string, label: string, meta: string[], attach?: { noteId: string } }, targetKind?: 'scene' | 'entry' }} props
 *   `targetKind`: what kind of document the suggestions shown inline in the text are for (default 'scene'; a Codex entry passes 'entry'). `resource` makes the same editor edit something else with a body: a Codex entry (`scene` is then `{ id, title, body, sha256 }`, `url` is
 *   GET /entries/:id, saved with PUT <url>/body). `label` names the text area, `meta` replaces the meta line under the title. `attach` (a note's text) adds "Attach file..." and drag-and-drop of files: each file is
 *   uploaded to the book and the returned Markdown link is inserted at the caret (or where it was dropped). `initialLine`: a 1-based line to put the caret on when the scene opens. `initialSelection` ({ from, to }, offsets in the text): select that range instead (a task's quote, M07-J02).
 *   Render with `key={scene.id}`: one editor (and one save controller) per open scene. `scene` is the GET scene answer; when its
 *   `sha256` changes later (the book was reconciled) the editor asks the server whether the file changed outside.
 */
export function SceneEditorPage({ book, scene, chapterLabel = null, objects = null, footerExtra = null, onStructureChanged, resource = undefined, targetKind = 'scene', initialLine = null, initialSelection = null }) {
  const hostRef = useRef(null);
  const viewRef = useRef(null);
  const ctlRef = useRef(null);
  const draftsRef = useRef(null);
  const extensionsRef = useRef(null);
  const pickerRef = useRef(() => {});
  const firstSha = useRef(true);
  const bridge = useEditorBridge();
  const { setEditor } = useWrites();
  const focus = useFocus();
  const shortcuts = useShortcuts();
  const shortcutsRef = useRef(shortcuts);
  const ai = useAi();
  const writing = useWriting();
  const writingRef = useRef(writing);
  const focusCompartment = useRef(new Compartment());
  const liveTimer = useRef(null);
  const grammarRef = useRef(/** @type {ReturnType<typeof createGrammarController> | null} */ (null)); // the open scene's grammar controller; null while checks are off
  const grammarVersion = useRef(0);
  const grammarListeners = useRef(new Set());
  const grammarBody = useRef(''); // the text the controller's findings were found in
  const grammarIgnoring = useRef(false);
  const styleRef = useRef(/** @type {ReturnType<typeof createStyleController> | null} */ (null)); // the open scene's style controller (M13-J03); null while style checks are off
  const styleVersion = useRef(0);
  const styleListeners = useRef(new Set());
  const checkFindings = useRef({ grammar: /** @type {any[]} */ ([]), style: /** @type {any[]} */ ([]) }); // what each controller found; the editor marks show them merged
  const key = draftKey(book.id, scene.id);
  const isEntry = Boolean(resource);
  // shared mode (M07-J03b): reviewers and viewers get a read-only editor; everyone signed in is told who else has the scene open; a stale save is kept as a suggestion
  const session = useSession();
  const can = abilities(session);
  const readOnlyRole = can.readOnly;
  const sharedMode = session.mode === 'shared';
  const [reviewId, setReviewId] = useState(/** @type {string | null} */ (null));
  const suggestionActions = useSuggestionActions({ bookId: book.id, onChanged: onStructureChanged });
  const suggestionsOn = useModule('suggestions');
  const [showInline, setShowInline] = useState(readShowInline);
  const inline = useInlineSuggestions({ bookId: book.id, target: { id: scene.id, kind: targetKind }, enabled: suggestionsOn, version: `${suggestionActions.stamp}|${scene.sha256 ?? ''}` });
  const inlineCount = inline.marks.length + inline.fieldHunks + inline.staleCount;
  const hiddenCount = inline.fieldHunks + inline.staleCount;
  // the marks the editor should show now; kept in a ref so a reload (which rebuilds the editor state) can draw them again
  const marksRef = useRef(/** @type {any[]} */ ([]));
  const shownMarks = useMemo(() => (suggestionsOn && showInline ? inline.marks.map((m) => ({ ...m, canDecide: can.decide })) : []), [suggestionsOn, showInline, inline.marks, can.decide]);
  const onDecideRef = useRef(/** @type {(id: string, decision: 'accept' | 'decline', hunkId: string) => Promise<boolean>} */ (async () => false));
  // grammar checks (M13-J02): only when the book has them on; the checker (a worker and its WASM) is not created otherwise
  const [grammarRev, setGrammarRev] = useState(0);
  const grammarPrefs = useApi(isEntry ? null : `/api/preferences?book=${encodeURIComponent(book.id)}`, String(grammarRev));
  const grammarSettings = grammarPrefs.data?.effective?.checks?.grammar ?? null;
  const grammarOn = !isEntry && grammarSettings?.enabled === true;
  const grammarSettingsKey = JSON.stringify(grammarSettings);
  const grammarSettingsRef = useRef(grammarSettings);
  // style checks (M13-J03): only when the book has them on; the check itself runs on the server
  const styleSettings = grammarPrefs.data?.effective?.checks?.style ?? null;
  const styleOn = !isEntry && styleSettings?.enabled === true;
  /** Draw grammar and style findings together, each duplicate concern once (mergeFindings). */
  const pushFindings = useCallback(() => {
    viewRef.current?.dispatch({ effects: setFindings.of(mergeFindings(checkFindings.current.grammar, checkFindings.current.style)) });
  }, []);
  const others = usePresence({ bookId: book.id, sceneId: scene.id, enabled: can.present && !isEntry });

  const [snap, setSnap] = useState(null);
  const [words, setWords] = useState(() => countWords(scene.body ?? ''));
  const [selected, setSelected] = useState(0);
  const [lineKind, setLineKind] = useState(() => detectLineEnding(scene.body ?? '').kind);
  const [pickerText, setPickerText] = useState('');
  const [showMarks, setShowMarks] = useState(readShowMarks);
  const [offer, setOffer] = useState(null);
  const [restoredFromQueue, setRestoredFromQueue] = useState(false); // shared mode: the buffer came back from the offline queue (M08-J04)
  const [discarded, setDiscarded] = useState([]);
  const [dialog, setDialog] = useState(null); // 'picker' | 'normalise' | 'discarded' | 'keep-mine'
  const [check, setCheck] = useState(/** @type {{ report: any | null, error: string | null } | null} */ (null)); // Check scene (M05-J06): the read-only report window
  const [note, setNote] = useState(null);
  const [copied, setCopied] = useState(null);
  const showMarksRef = useRef(showMarks);
  const applyTextRef = useRef(() => {});
  const focusRef = useRef(focus);
  const noteTimer = useRef(null);
  const attachRef = useRef(null);
  const fileInputRef = useRef(null);
  const [attaching, setAttaching] = useState(false);
  const names = nameIndex(objects);

  const flash = useCallback((message, { sticky = false } = {}) => {
    clearTimeout(noteTimer.current);
    setNote(message);
    if (!sticky) noteTimer.current = setTimeout(() => setNote(null), 5000);
  }, []);

  const refreshDiscarded = useCallback(async () => {
    const list = await draftsRef.current?.listDiscarded(key).catch(() => []);
    setDiscarded(list ?? []);
  }, [key]);

  /** Replace the whole buffer (reload, restore, normalise). The undo history starts fresh. */
  const applyText = useCallback((text, { keepLine = false } = {}) => {
    const view = viewRef.current;
    if (!view) return;
    const line = caretLine(view.state);
    const { state, lineEndings } = loadBuffer(text, extensionsRef.current);
    view.setState(state);
    view.dispatch({ effects: [setMarks(showMarksRef.current), setSuggestionMarks.of(marksRef.current)] });
    setLineKind(lineEndings.kind);
    setWords(countWords(text));
    writingRef.current.setLiveBody(text);
    grammarRef.current?.docChanged((grammarVersion.current += 1), view.state.doc.toString());
    styleRef.current?.docChanged((styleVersion.current += 1), view.state.doc.toString());
    setSelected(0);
    if (keepLine) {
      const at = view.state.doc.line(Math.min(line, view.state.doc.lines)).from;
      view.dispatch({ selection: { anchor: at } });
    }
  }, []);

  useEffect(() => {
    writingRef.current = writing;
    focusRef.current = focus;
    shortcutsRef.current = shortcuts;
    applyTextRef.current = applyText;
  });

  /** Upload a file and put the link it comes back with into the text (at `at`, else at the caret). Nothing is inserted when the upload fails. */
  const attachNoteId = resource?.attach?.noteId ?? null;
  const attachFile = useCallback(
    async (file, at = null) => {
      if (attachNoteId === null) return;
      setAttaching(true);
      const r = await uploadAttachment(book.id, file, attachNoteId);
      setAttaching(false);
      const view = viewRef.current;
      if (!r.ok || !view) {
        flash(r.ok ? 'The editor is not ready.' : r.message, { sticky: true });
        return;
      }
      const pos = at ?? view.state.selection.main.head;
      view.dispatch({ changes: { from: pos, insert: r.markdown }, selection: { anchor: pos + r.markdown.length }, scrollIntoView: true });
      view.focus();
      flash(`Attached ${r.path}`);
    },
    [book.id, attachNoteId, flash],
  );
  useEffect(() => {
    attachRef.current = attachNoteId === null ? null : attachFile;
  });

  // ---- focus mode: typewriter scrolling and dimming are only on while focused
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: focusCompartment.current.reconfigure(focusExtensions({ typewriter: focus.active && focus.options.typewriter, dim: focus.active && focus.options.dim })),
    });
  }, [focus.active, focus.options.typewriter, focus.options.dim]);

  // ---- the editor, the save controller and the draft store live and die with this scene
  useEffect(() => {
    const drafts = createDraftStore();
    // shared mode, scenes only: unsent text is also kept in the offline queue (M08-J04); personal mode keeps the draft store alone
    const queue = sharedMode && !resource ? getOfflineQueue() : null;
    const fileText = scene.body ?? '';
    const ctl = createSaveController({
      bookId: book.id,
      sceneId: scene.id,
      text: fileText,
      sha256: scene.sha256 ?? null,
      resourceUrl: resource?.url,
      shared: sharedMode && !resource,
      offlineQueue: queue,
      drafts,
      onChange: setSnap,
      onSaved: (words) => writingRef.current.applySaved(words),
    });
    draftsRef.current = drafts;
    ctlRef.current = ctl;

    const runCommand = (cmd) => () => {
      const view = viewRef.current;
      return view ? cmd(view) : false;
    };
    const extensions = [
      history(),
      // the editor's shortcuts come from the registry (M07-J04), so a rebound chord works at once
      registryKeymap(() => shortcutsRef.current.bindings, {
        'editor.bold': runCommand(bold),
        'editor.italic': runCommand(italic),
        'editor.link': () => (pickerRef.current(), true),
        'editor.note': runCommand(authorNote),
        'editor.sceneBreak': runCommand(sceneBreak),
        'editor.save': () => (void ctl.saveNow(), true),
        'editor.checkScene': () => (grammarRef.current?.checkNow(), styleRef.current?.checkNow(), true),
      }),
      keymap.of([...historyKeymap, ...defaultKeymap]),
      decoratedMarkdown(),
      continuityMarks(),
      findingMarks(),
      suggestionMarks((id, hunkId, decision) => onDecideRef.current(id, decision, hunkId)),
      marksExtension(readShowMarks()),
      placeholder('Start writing…'),
      ...(readOnlyRole ? [EditorState.readOnly.of(true)] : []),
      // pasted text takes the file's own line ending, so a CRLF scene never gains a bare LF
      EditorView.clipboardInputFilter.of((text, state) => text.replace(/\r\n|\r|\n/g, state.lineBreak)),
      EditorView.contentAttributes.of({ 'aria-label': resource?.label ?? 'Scene text', spellcheck: 'true' }),
      EditorView.contentAttributes.compute([EditorState.readOnly], (state) => (state.facet(EditorState.readOnly) ? { 'aria-readonly': 'true' } : {})),
      focusCompartment.current.of(focusExtensions({ typewriter: false, dim: false })),
      EditorView.updateListener.of((u) => {
        if (u.docChanged) {
          const text = serialise(u.state);
          ctl.edit(text);
          setWords(countWords(text));
          writingRef.current.reportEdit();
          grammarRef.current?.docChanged((grammarVersion.current += 1), u.state.doc.toString());
          styleRef.current?.docChanged((styleVersion.current += 1), u.state.doc.toString());
          clearTimeout(liveTimer.current);
          liveTimer.current = setTimeout(() => writingRef.current.setLiveBody(text), 250);
        }
        if (u.docChanged || u.selectionSet) setSelected(selectionWords(u.state));
      }),
      EditorView.domEventHandlers({
        blur: () => {
          void ctl.blur();
        },
        // files dropped on a note's text are attached where they were dropped
        dragover: (e) => {
          if (attachRef.current && e.dataTransfer?.types?.includes('Files')) {
            e.preventDefault();
            return true;
          }
          return false;
        },
        drop: (e, view) => {
          const files = [...(e.dataTransfer?.files ?? [])];
          if (!attachRef.current || files.length === 0) return false;
          e.preventDefault();
          const at = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.selection.main.head;
          files.forEach((file, i) => void attachRef.current(file, i === 0 ? at : null));
          return true;
        },
      }),
    ];
    extensionsRef.current = extensions;
    const { state } = loadBuffer(fileText, extensions);
    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;

    let cancelled = false;
    Promise.all([drafts.get(key), queue ? queue.get(book.id, scene.id) : null]).then(([draft, entry]) => {
      if (cancelled) return;
      if (entry) {
        // the queue is the same buffer as the draft: it is not offered a second time
        const what = entry.text === fileText ? 'none' : decideRestore(entry, scene.sha256 ?? null);
        if (what === 'none') {
          void queue.remove(book.id, scene.id);
        } else if (what === 'restore') {
          // made against the version the server has now: back into the editor, saved as soon as the server can be reached
          ctl.restoreDraft({ text: entry.text, base_sha256: entry.baseSha256 });
          applyTextRef.current(entry.text);
          setRestoredFromQueue(true);
        } else {
          // the server has newer text: the queue is never content. Send it from its old base; the server keeps it as a suggestion (409 STALE) and the stale panel opens.
          void ctl.sendBuffered({ text: entry.text, baseSha256: entry.baseSha256 });
        }
        return;
      }
      if (!draft) return;
      if (draft.text === fileText) {
        void drafts.clear(key); // a leftover of a save that did land
        return;
      }
      setOffer(draftOffer(draft, fileText));
    });
    drafts.listDiscarded(key).then((list) => {
      if (!cancelled) setDiscarded(list);
    });

    const unregister = bridge.register({
      sceneId: scene.id,
      caretLine: () => (viewRef.current ? caretLine(viewRef.current.state) : null),
      flush: () => ctl.flush(),
      isConflict: () => ctl.snapshot().state === 'conflict',
      jumpToLine(n) {
        const v = viewRef.current;
        if (!v) return;
        const line = v.state.doc.line(Math.min(Math.max(1, n), v.state.doc.lines));
        v.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'center' }) });
        v.focus();
      },
      // M05-J02: the continuity underline is a decoration only; selecting a range moves the selection, never the text
      setContinuityMarks(marks) {
        viewRef.current?.dispatch({ effects: setContinuityMarks.of(marks) });
      },
      selectRange(n, from, to) {
        const v = viewRef.current;
        if (!v) return;
        const line = v.state.doc.line(Math.min(Math.max(1, n), v.state.doc.lines));
        const a = Math.min(line.from + from, line.to);
        const b = Math.min(line.from + to, line.to);
        v.dispatch({ selection: { anchor: a, head: Math.max(a, b) }, effects: EditorView.scrollIntoView(a, { y: 'center' }) });
        v.focus();
      },
      // M13-J02: grammar checks. The panel reads the controller through these; the text changes only through applyFinding.
      grammar: {
        snapshot: () => grammarRef.current?.snapshot() ?? null,
        subscribe(fn) {
          grammarListeners.current.add(fn);
          return () => grammarListeners.current.delete(fn);
        },
      },
      applyFinding(id, index) {
        const v = viewRef.current;
        return v ? applyFinding(v, id, index) : { ok: false, code: 'NOT_FOUND' };
      },
      selectBodyRange(from, to) {
        const v = viewRef.current;
        if (!v) return;
        const size = v.state.doc.length;
        const a = Math.min(Math.max(0, from), size);
        const b = Math.min(Math.max(a, to), size);
        v.dispatch({ selection: { anchor: a, head: b }, effects: EditorView.scrollIntoView(a, { y: 'center' }) });
        v.focus();
      },
      checkNow: () => {
        grammarRef.current?.checkNow();
        styleRef.current?.checkNow();
      },
      // M13-J03: style checks. The panel reads the style controller here; Dismiss saves a dismissal file (never changes the text) and checks again.
      style: {
        snapshot: () => styleRef.current?.snapshot() ?? null,
        subscribe(fn) {
          styleListeners.current.add(fn);
          return () => styleListeners.current.delete(fn);
        },
      },
      async dismissStyleFinding(id, note) {
        const snap = styleRef.current?.snapshot();
        const found = snap?.findings.find((f) => f.id === id);
        if (!snap || !found) return { ok: false, code: 'NOT_FOUND' };
        try {
          const fingerprint = await styleFingerprint(found, snap.body);
          const payload = { fingerprint, rule: found.ruleId, sceneId: scene.id, text: found.original, ...(note ? { note } : {}) };
          const r = await postJson(`/api/books/${encodeURIComponent(book.id)}/checks/style/dismissals`, payload);
          const already = r.status === 409 && (r.json?.error ?? r.json?.code) === 'ALREADY_DISMISSED';
          if (r.status !== 200 && r.status !== 201 && !already) return { ok: false, code: 'REFUSED', message: r.json?.message ?? `Not saved (${r.status}).` };
          styleRef.current?.checkNow();
          return { ok: true };
        } catch {
          return { ok: false, code: 'OFFLINE', message: 'The server could not be reached.' };
        }
      },
      ignoreFinding(id) {
        const found = grammarRef.current?.snapshot().findings.find((f) => f.id === id);
        if (!found) return;
        grammarIgnoring.current = true;
        try {
          grammarRef.current.ignore(found, grammarBody.current);
        } finally {
          grammarIgnoring.current = false;
        }
      },
      reloadGrammarSettings: () => setGrammarRev((n) => n + 1),
      baseSha: () => ctl.snapshot().baseSha256,
      selection() {
        const v = viewRef.current;
        const r = v?.state.selection.main;
        return v && r && !r.empty ? { from: r.from, to: r.to, text: v.state.sliceDoc(r.from, r.to) } : null;
      },
      text: () => ctl.snapshot().text,
      async reload() {
        const r = await ctl.checkDisk();
        if (r.action === 'reload') applyTextRef.current(r.text, { keepLine: true });
        return r;
      },
    });
    const unregisterFocus = focusRef.current.register();
    const onPageHide = () => ctl.mirrorForUnload();
    const onBeforeUnload = (e) => {
      ctl.mirrorForUnload();
      if (ctl.needsPrompt()) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const onKeyDown = (e) => {
      if (shortcutsRef.current.matches(e, 'editor.save')) {
        e.preventDefault();
        void ctl.saveNow();
      }
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      cancelled = true;
      unregister();
      unregisterFocus();
      clearTimeout(liveTimer.current);
      writingRef.current.setLiveBody(null);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('keydown', onKeyDown);
      // leaving: save first (up to 3 s); if that does not finish the draft is kept
      const done = () => ctl.dispose();
      ctl.flush().then(done, done);
      view.destroy();
      viewRef.current = null;
      ctlRef.current = null;
      clearTimeout(noteTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one editor per scene id; later `scene` props are handled below
  }, [book.id, scene.id]);

  useEffect(() => {
    grammarSettingsRef.current = grammarSettings;
  });
  // ---- grammar checks: one controller per open scene while the book has them on (no controller, no worker otherwise)
  useEffect(() => {
    const tell = () => {
      for (const fn of [...grammarListeners.current]) fn();
    };
    const view = viewRef.current;
    if (!grammarOn || !view) {
      grammarRef.current = null;
      tell();
      return undefined;
    }
    const ctl = createGrammarController({
      sceneId: scene.id,
      createWorker: () => new Worker(new URL('../grammar/harper.worker.js', import.meta.url), { type: 'module' }),
      setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
      clearTimeout: (id) => globalThis.clearTimeout(id),
      now: () => Date.now(),
      onFindings: (list) => {
        if (!grammarIgnoring.current && viewRef.current) grammarBody.current = viewRef.current.state.doc.toString();
        checkFindings.current.grammar = list;
        pushFindings();
      },
    });
    grammarRef.current = ctl;
    const found = checkFindings.current;
    const unsubscribe = ctl.subscribe(tell);
    ctl.docChanged((grammarVersion.current += 1), view.state.doc.toString());
    tell();
    return () => {
      unsubscribe();
      ctl.dispose();
      if (grammarRef.current === ctl) grammarRef.current = null;
      found.grammar = [];
      pushFindings(); // the underlines go with the checker
      tell();
    };
  }, [grammarOn, book.id, scene.id, pushFindings]);
  useEffect(() => {
    if (grammarOn && grammarSettingsRef.current) grammarRef.current?.configure(grammarSettingsRef.current);
  }, [grammarOn, grammarSettingsKey, book.id, scene.id]);

  // ---- style checks (M13-J03): one controller per open scene while the book has them on; it asks the server, so no request is made while they are off
  const styleSettingsKey = JSON.stringify(styleSettings);
  const styleSettingsRef = useRef(styleSettings);
  useEffect(() => {
    styleSettingsRef.current = styleSettings;
  });
  useEffect(() => {
    const tell = () => {
      for (const fn of [...styleListeners.current]) fn();
    };
    const view = viewRef.current;
    if (!styleOn || !view) {
      styleRef.current = null;
      tell();
      return undefined;
    }
    const ctl = createStyleController({
      sceneId: scene.id,
      request: async (req) => {
        const r = await postJson(`/api/books/${encodeURIComponent(book.id)}/checks/style/check`, req);
        if (r.status !== 200) throw new Error(r.json?.message ?? `The style check was refused (${r.status}).`);
        return r.json;
      },
      setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
      clearTimeout: (id) => globalThis.clearTimeout(id),
      now: () => Date.now(),
      onFindings: (list) => {
        checkFindings.current.style = list;
        pushFindings();
      },
    });
    styleRef.current = ctl;
    const found = checkFindings.current;
    const unsubscribe = ctl.subscribe(tell);
    ctl.docChanged((styleVersion.current += 1), view.state.doc.toString());
    tell();
    return () => {
      unsubscribe();
      ctl.dispose();
      if (styleRef.current === ctl) styleRef.current = null;
      found.style = [];
      pushFindings();
      tell();
    };
  }, [styleOn, book.id, scene.id, pushFindings]);
  useEffect(() => {
    if (styleOn && styleSettingsRef.current) styleRef.current?.configure(styleSettingsRef.current);
  }, [styleOn, styleSettingsKey, book.id, scene.id]);

  // ---- pending suggestions drawn in the text: push the marks whenever they change (a reload draws the last ones again, see applyText)
  useEffect(() => {
    marksRef.current = shownMarks;
    viewRef.current?.dispatch({ effects: setSuggestionMarks.of(shownMarks) });
  }, [shownMarks]);
  useEffect(() => {
    onDecideRef.current = async (id, decision, hunkId) => {
      const { saved } = await ctlRef.current.flush(); // the file must hold what the author sees before a hunk is applied to it
      if (!saved) {
        flash('The text has changes that could not be saved yet. Try again once it is saved.');
        return false;
      }
      return suggestionActions.decide(id, decision, hunkId); // reloads the editor, then the marks are fetched again (the actions' stamp changes)
    };
  });
  const toggleInline = () => {
    const next = !showInline;
    setShowInline(next);
    writeShowInline(next);
  };

  // ---- opened from a link to a line (the Scene notes list): put the caret there
  useEffect(() => {
    const view = viewRef.current;
    if (!initialLine || !view) return;
    const line = view.state.doc.line(Math.min(Math.max(1, initialLine), view.state.doc.lines));
    view.dispatch({ selection: { anchor: line.from }, effects: EditorView.scrollIntoView(line.from, { y: 'center' }) });
    view.focus();
  }, [initialLine, scene.id]);

  // ---- opened from a task: select its quote
  useEffect(() => {
    const view = viewRef.current;
    if (!initialSelection || !view) return;
    const size = view.state.doc.length;
    const from = Math.min(initialSelection.from, size);
    const to = Math.min(initialSelection.to, size);
    view.dispatch({ selection: { anchor: from, head: to }, effects: EditorView.scrollIntoView(from, { y: 'center' }) });
    view.focus();
  }, [initialSelection?.from, initialSelection?.to, scene.id]); // eslint-disable-line react-hooks/exhaustive-deps -- selecting is keyed by the range, not the object

  // ---- tell the top bar what the editor is doing
  useEffect(() => {
    if (snap) setEditor({ bookId: book.id, state: snap.state, savedAt: snap.savedAt });
  }, [snap, book.id, setEditor]);
  useEffect(() => () => setEditor(null), [setEditor]);

  // Receipts (contract 2c): leaving this scene (another one opened, the editor closed) or hiding the page records the author's saved changes
  useEffect(() => {
    const bookId = book.id;
    const sceneId = scene.id;
    if (readOnlyRole) return undefined; // nothing of theirs to record (and the server would refuse it)
    const onHide = () => flushOnLeave(bookId, sceneId, { keepalive: true });
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      flushOnLeave(bookId, sceneId);
    };
  }, [book.id, scene.id, readOnlyRole]);

  // ---- the file may have changed outside (the book was reconciled and the scene came back with another hash)
  useEffect(() => {
    if (firstSha.current) {
      firstSha.current = false;
      return;
    }
    const ctl = ctlRef.current;
    if (!ctl || scene.sha256 === ctl.snapshot().baseSha256) return;
    const before = ctl.snapshot().text;
    ctl.checkDisk().then((r) => {
      if (r.action === 'reload') {
        applyText(r.text, { keepLine: true });
        flash('Updated from disk');
        // the text changed outside and the buffer was clean: keep a copy of what is on disk now, so it can be found again
        if (r.text !== before && !isEntry) {
          void send(bookUrl(book.id, `/scenes/${encodeURIComponent(scene.id)}/revisions`), { reason: 'external' }).then(() => writingRef.current.bumpRevisions());
        }
      }
    });
  }, [scene.sha256, applyText, flash, book.id, scene.id, isEntry]);

  // ---- a conflict must be seen: it ends focus mode
  const conflicted = snap?.state === 'conflict';
  const exitFocus = focus.exit;
  useEffect(() => {
    if (conflicted) exitFocus();
  }, [conflicted, exitFocus]);

  // ---- toolbar and picker
  const runCmd = (cmd) => {
    const view = viewRef.current;
    if (!view) return;
    cmd(view);
    view.focus();
  };
  const openPicker = useCallback(() => {
    const view = viewRef.current;
    const r = view?.state.selection.main;
    setPickerText(view && r ? view.state.sliceDoc(r.from, r.to) : '');
    setDialog('picker');
  }, []);
  useEffect(() => {
    pickerRef.current = () => {
      if (!viewRef.current?.state.readOnly) openPicker();
    };
  }, [openPicker]);
  const pick = (slug) => {
    setDialog(null);
    const view = viewRef.current;
    if (!view) return;
    insertLink(slug)(view);
    view.focus();
  };
  // ---- optional AI (only when the book has an active provider): tell the workshop which scene is open, and start a rewrite of the selection
  const { setScene: setAiScene } = ai;
  useEffect(() => {
    if (isEntry) return undefined;
    setAiScene({ id: scene.id, title: scene.title, path: bookRelative(book.path ?? '', scene.path ?? '') });
    return () => setAiScene(null);
  }, [isEntry, setAiScene, scene.id, scene.title, scene.path, book.path]);
  const rewriteSelection = async () => {
    const view = viewRef.current;
    const range = view?.state.selection.main;
    if (!view || !range || range.empty) {
      flash('Select the text you want rewritten first.');
      return;
    }
    const { saved } = await ctlRef.current.flush();
    if (!saved) {
      flash('The scene has changes that could not be saved yet. Try again once it is saved.');
      return;
    }
    ai.startRewrite({ sceneId: scene.id, from: range.from, to: range.to, text: view.state.sliceDoc(range.from, range.to) });
  };
  // "Run a prompt" (M07-J04): the selection (if any) goes to the prompt runner; the runner previews every send and sends nothing by itself
  const runPrompt = async () => {
    const view = viewRef.current;
    const range = view?.state.selection.main;
    const { saved } = await ctlRef.current.flush();
    if (!saved) {
      flash('The scene has changes that could not be saved yet. Try again once it is saved.');
      return;
    }
    ai.startPrompt(view && range && !range.empty ? { sceneId: scene.id, from: range.from, to: range.to, text: view.state.sliceDoc(range.from, range.to) } : null);
  };
  // "Check scene" (M05-J06): save, then ask for the local report. It never changes the text and the check writes nothing.
  const checkScene = async () => {
    const { saved } = await ctlRef.current.flush();
    if (!saved) {
      flash('The scene has changes that could not be saved yet. Try again once it is saved.');
      return;
    }
    setCheck({ report: null, error: null });
    const r = checkRequest(book.id, scene.id);
    const { status, json } = await send(r.url, r.body);
    setCheck(status === 200 ? { report: json, error: null } : { report: null, error: explainSuggestionFailure(status, json) });
  };
  const toggleMarks = () => {
    const next = !showMarks;
    setShowMarks(next);
    showMarksRef.current = next;
    writeShowMarks(next);
    viewRef.current?.dispatch({ effects: setMarks(next) });
  };

  // ---- draft banner
  const restoreDraftNow = () => {
    const ctl = ctlRef.current;
    if (!ctl || !offer) return;
    const result = ctl.restoreDraft(offer);
    applyText(offer.text);
    setOffer(null);
    if (result === 'conflict') flash('The file changed since this draft was made. Choose what to keep.', { sticky: true });
  };
  const discardDraftNow = async () => {
    await draftsRef.current?.discard(key);
    setOffer(null);
    await refreshDiscarded();
  };
  const restoreDiscarded = async (d) => {
    const ctl = ctlRef.current;
    if (!ctl) return;
    ctl.restoreDraft(d);
    applyText(d.text);
    await draftsRef.current?.removeDiscarded(key, d.discarded_at);
    setDialog(null);
    await refreshDiscarded();
  };

  // ---- conflict choices
  const keepMine = async () => {
    setDialog(null);
    await ctlRef.current?.keepMine();
  };
  const useFile = async () => {
    const r = await ctlRef.current?.adoptDisk();
    if (r?.ok) {
      applyText(r.text);
      await refreshDiscarded();
      flash("Showing the file's version. Your text is kept in Discarded drafts for 7 days.");
    } else flash("The file's version could not be read. Your text is still here.", { sticky: true });
  };
  // shared mode: someone else saved first; their version is on disk and ours is a suggestion, so nothing is kept in the discarded-drafts list
  const useTheirs = async () => {
    const kept = ctlRef.current?.snapshot().conflict?.suggestionId != null;
    const r = await ctlRef.current?.adoptDisk({ preserve: !kept });
    if (r?.ok) {
      applyText(r.text);
      await refreshDiscarded();
      flash(kept ? 'Showing their version. Your text is kept as a suggestion in the side panel.' : "Showing their version. Your text is kept in Discarded drafts for 7 days.");
    } else flash('Their version could not be read. Your text is still here.', { sticky: true });
  };
  const saveCopy = async () => {
    const ctl = ctlRef.current;
    if (!ctl) return { ok: false, message: 'The editor is not ready.' };
    const text = ctl.snapshot().text;
    const title = `${scene.title || 'Untitled scene'} (my version)`;
    const { status, json } = await send(bookUrl(book.id, '/scenes'), {
      chapter: scene.chapter,
      act: scene.act,
      after: scene.id,
      title,
      slug: slugify(title),
      body: text,
    });
    if (status !== 201 || !json?.id) {
      return { ok: false, message: status === 0 ? 'The server could not be reached. Nothing was copied.' : `The copy could not be made (${json?.code ?? status}). Your text is still here.` };
    }
    onStructureChanged?.(json);
    const r = await ctl.adoptDisk({ preserve: false });
    if (r.ok) applyText(r.text);
    flash(`Saved your text as a new scene, "${title}". `, { sticky: true });
    setCopied({ id: json.id, title });
    return { ok: true };
  };
  // ---- mixed line endings
  const normalise = async () => {
    const ctl = ctlRef.current;
    if (!ctl) return;
    // the file's own text (the read-only buffer has already turned every ending into a plain line break)
    const text = ctl.snapshot().text;
    const { target } = normalisePreview(text);
    const next = normaliseLineEndings(text, target);
    setDialog(null);
    applyText(next);
    ctl.edit(next);
    await ctl.saveNow();
    flash(`Line endings normalised to ${target === '\r\n' ? 'CRLF' : 'LF'}.`);
  };

  /** The header's POV and Status chips: flush the open text, then the same one-field write the inspector makes (POST /scenes/:id/fields). */
  const changeField = async (field, value) => {
    const { saved } = await ctlRef.current.flush();
    if (!saved) {
      flash('Not changed: the scene has text that could not be saved yet.', { sticky: true });
      return false;
    }
    const { status: code } = await send(bookUrl(book.id, `/scenes/${encodeURIComponent(scene.id)}/fields`), { [field]: value });
    if (code !== 200) {
      flash(field === 'pov' ? 'POV not changed. Try again.' : 'Status not changed. Try again.', { sticky: true });
      return false;
    }
    onStructureChanged?.();
    return true;
  };

  const state = snap?.state ?? 'clean';
  const showQueuedNotice = restoredFromQueue && state !== 'saved' && state !== 'clean' && state !== 'conflict';
  const mixed = lineKind === 'mixed';
  const pov = scene.pov ? names.nameOf(scene.pov) : null;
  const meta = resource ? [...resource.meta, `${words} ${words === 1 ? 'word' : 'words'}`] : [chapterLabel, scene.status ?? 'no status', pov ? `POV ${pov}` : null, `${words} ${words === 1 ? 'word' : 'words'}`].filter(Boolean);
  const preview = mixed ? normalisePreview(snap?.text ?? scene.body ?? '') : null;
  const where = sceneWhere(book, scene.id, chapterLabel);
  const totals = wordTotals(book, scene.id, words);
  const characters = (objects ?? []).filter((o) => o.kind === 'entry' && o.type === 'character' && typeof o.slug === 'string');
  const povValue = scene.pov ?? scene.front_matter?.pov ?? '';
  const noteItems = isEntry ? [] : sceneNoteList(snap?.text ?? scene.body ?? '').map((n) => ({ key: n.offset, label: `Line ${n.line}`, text: n.text, onPick: () => bridge.current()?.jumpToLine?.(n.line) }));

  return (
    <div className="editor-column" data-focus={focus.active ? 'on' : 'off'} data-typewriter={focus.active && focus.options.typewriter ? 'on' : 'off'}>
      {focus.active && (
        <div className="focus-strip" role="region" aria-label="Focus mode">
          <span className="focus-title">{scene.title}</span>
          <SaveStatus bookId={book.id} />
          <label className="focus-option">
            <input type="checkbox" checked={focus.options.typewriter} onChange={(e) => focus.setOption('typewriter', e.target.checked)} /> Typewriter scrolling
          </label>
          <label className="focus-option">
            <input type="checkbox" checked={focus.options.dim} onChange={(e) => focus.setOption('dim', e.target.checked)} /> Dim other paragraphs
          </label>
          <button type="button" className="btn" onClick={focus.exit}>
            Exit focus
          </button>
        </div>
      )}
      <ReferenceLayout aside={isEntry ? null : <ReferenceAside bookId={book.id} notes={noteItems} />}>
        {!isEntry && !focus.active && (
          <SceneHeader
            line={where.line ?? chapterLabel}
            title={scene.title}
            status={scene.status ?? ''}
            pov={povValue}
            povName={povValue ? names.nameOf(povValue) : undefined}
            povOptions={characters.map((o) => ({ value: o.slug, label: o.title ?? o.slug }))}
            location={sceneLocation(scene.front_matter, names.nameOf)}
            words={totals.scene ?? words}
            canEdit={!readOnlyRole && !mixed}
            onChange={changeField}
          />
        )}
        {!focus.active && (
          <EditorToolbar
            onBold={() => runCmd(bold)}
            onItalic={() => runCmd(italic)}
            onLink={() => pickerRef.current()}
            onNote={() => runCmd(authorNote)}
            onSceneBreak={() => runCmd(sceneBreak)}
            showMarks={showMarks}
            onToggleMarks={toggleMarks}
            onFocus={focus.toggle}
            onCheck={!isEntry && !readOnlyRole ? checkScene : undefined}
            onRewrite={ai.available && !isEntry && !readOnlyRole ? rewriteSelection : undefined}
            onWorkshop={ai.available && !isEntry && !readOnlyRole ? ai.toggle : undefined}
            onPrompts={ai.available && !isEntry && !readOnlyRole ? runPrompt : undefined}
            disabled={mixed || readOnlyRole}
          />
        )}
        {readOnlyRole && (
          <section className="editor-notice" role="region" aria-label="Read-only">
            <p>
              <strong>{can.suggest ? 'You are reviewing this scene.' : 'You can read this scene, but not change it.'}</strong>{' '}
              {can.suggest ? 'Select some text, then use Comment on selection or Suggest change in the side panel. The author decides what to accept.' : 'Ask the owner for a reviewer or editor role to comment or edit.'}
            </p>
          </section>
        )}
        <PresenceNote users={others} />
        {mixed && (
          <section className="editor-notice" role="region" aria-label="Mixed line endings">
            <p>
              <strong>This scene mixes line endings, so it is read-only.</strong> Some lines end one way and some another; editing it could change lines you did not touch.
            </p>
            <button type="button" className="btn" onClick={() => setDialog('normalise')}>
              Normalise line endings…
            </button>
          </section>
        )}
        {showQueuedNotice && (
          <p className="editor-offline editor-queued" role="status" data-testid="queued-notice">
            {RESTORED_NOTICE}
          </p>
        )}
        {offer && state !== 'conflict' && (
          <section className="editor-notice" role="region" aria-label="Unsaved changes found">
            <p>You have unsaved changes from {formatTime(offer.at)}.</p>
            <div className="editor-notice-actions">
              <button type="button" className="btn btn-primary" onClick={restoreDraftNow}>
                Restore
              </button>
              <button type="button" className="btn" onClick={discardDraftNow}>
                Discard
              </button>
            </div>
          </section>
        )}
        {state === 'conflict' && snap && snap.conflict?.stale && (
          <StalePanel
            snapshot={snap}
            title={scene.title}
            canReview={can.decide && Boolean(snap.conflict.suggestionId)}
            onReview={() => setReviewId(snap.conflict?.suggestionId ?? null)}
            onUseCurrent={useTheirs}
          />
        )}
        {state === 'conflict' && snap && !snap.conflict?.stale && (
          <ConflictPanel
            snapshot={snap}
            title={scene.title}
            onCheckDisk={() => ctlRef.current?.checkDisk()}
            onKeepMine={() => setDialog('keep-mine')}
            onUseFile={useFile}
            onSaveCopy={resource ? undefined : saveCopy}
          />
        )}
        {state === 'error' && snap?.error && (
          <section className="editor-notice editor-notice-danger" role="alert">
            <p>
              <strong>This scene could not be saved</strong> (the server answered {snap.error.status}). Your text is kept here and in this browser.
            </p>
            <button type="button" className="btn" onClick={() => ctlRef.current?.saveNow()}>
              Try again
            </button>
          </section>
        )}
        {state === 'offline' && (
          <p className="editor-offline" role="status">
            Can't reach StoryForge — retrying. Keep writing; your text is kept in this browser.{' '}
            <button type="button" className="btn row-button" onClick={() => ctlRef.current?.saveNow()}>
              Retry now
            </button>
          </p>
        )}
        {note && (
          <p className="editor-flash" role="status">
            {note}
            {copied && (
              <>
                {' '}
                <Link to={`/books/${encodeURIComponent(book.id)}?scene=${encodeURIComponent(copied.id)}`}>Open it</Link>
              </>
            )}
          </p>
        )}
        {suggestionActions.error && !reviewId && (
          <p className="editor-flash" role="alert">
            {suggestionActions.error}{' '}
            <button type="button" className="btn row-button" onClick={suggestionActions.clearError}>
              Dismiss
            </button>
          </p>
        )}
        {suggestionsOn && inlineCount > 0 && (
          <div className="sg-inline-bar" role="region" aria-label="Suggestions in the text">
            <button type="button" className="btn btn-small" aria-pressed={showInline} onClick={toggleInline}>
              Suggestions: {inlineCount}
            </button>
            {hiddenCount > 0 && (
              <>
                <span className="muted">{`${hiddenCount} suggested ${hiddenCount === 1 ? 'change' : 'changes'} can't be shown in the text`}</span>
                <button type="button" className="btn btn-small" onClick={() => setReviewId(inline.firstId)}>
                  Review
                </button>
              </>
            )}
          </div>
        )}
        <article className="paper editor-paper">
          {isEntry && (
            <>
              <h1>{scene.title}</h1>
              <p className="paper-meta">{meta.join(' · ')}</p>
            </>
          )}
          <div className="editor-surface" ref={hostRef} />
          <footer className="paper-footer">
            <span className="muted" aria-live="polite">
              {describeCount(words, selected)}
            </span>
            <span className="editor-footer-actions">
              {resource?.attach && (
                <>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ACCEPT}
                    hidden
                    aria-label="Choose a file to attach"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file) void attachFile(file);
                    }}
                  />
                  <button type="button" className="btn row-button" disabled={attaching} onClick={() => fileInputRef.current?.click()}>
                    {attaching ? 'Attaching…' : 'Attach file…'}
                  </button>
                </>
              )}
              {discarded.length > 0 && (
                <button type="button" className="btn row-button" onClick={() => setDialog('discarded')}>
                  Discarded drafts ({discarded.length})
                </button>
              )}
              {footerExtra}
            </span>
          </footer>
        </article>
        {!isEntry && <WritingStrip bookId={book.id} totals={totalsText(where.index ? `Scene ${where.index}` : scene.title, totals)} />}
      </ReferenceLayout>

      {reviewId && <SuggestionDialog key={reviewId} bookId={book.id} suggestionId={reviewId} version={String(snap?.baseSha256 ?? '')} actions={suggestionActions} canDecide={can.decide} onClose={() => setReviewId(null)} />}
      {suggestionActions.ui}
      {check && <CheckDialog bookId={book.id} sceneTitle={scene.title} report={check.report} error={check.error} makeTask onClose={() => setCheck(null)} />}
      {dialog === 'picker' && <LinkPicker objects={objects} bookId={book.id ?? null} selectedText={pickerText} onPick={pick} onClose={() => setDialog(null)} />}
      {dialog === 'normalise' && preview && (
        <InfoDialog
          title="Normalise line endings"
          onClose={() => setDialog(null)}
          actions={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={normalise}>
                Normalise and save
              </button>
            </>
          }
        >
          <p>
            {preview.changing} of {preview.total} line endings will change to {preview.target === '\r\n' ? 'CRLF (Windows)' : 'LF (Unix)'}, the ending most lines already use. Nothing else in the text
            changes. The scene is saved once.
          </p>
        </InfoDialog>
      )}
      {dialog === 'keep-mine' && (
        <InfoDialog
          title="Keep your version?"
          onClose={() => setDialog(null)}
          actions={
            <>
              <button type="button" className="btn" onClick={() => setDialog(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={keepMine}>
                Overwrite the file
              </button>
            </>
          }
        >
          <p>This replaces the version on disk with the text in the editor.</p>
        </InfoDialog>
      )}
      {dialog === 'discarded' && (
        <InfoDialog
          title="Discarded drafts"
          onClose={() => setDialog(null)}
          actions={
            <button type="button" className="btn" onClick={() => setDialog(null)}>
              Close
            </button>
          }
        >
          <p className="muted">Text you chose not to keep is held here for 7 days.</p>
          <ul className="picker-list">
            {discarded.map((d) => (
              <li key={d.discarded_at} className="discarded-item">
                <span>
                  {formatTime(d.at)} · {d.text.slice(0, 80).replace(/\s+/g, ' ')}
                  {d.text.length > 80 ? '…' : ''}
                </span>
                <button type="button" className="btn row-button" onClick={() => restoreDiscarded(d)}>
                  Restore into the editor
                </button>
              </li>
            ))}
          </ul>
        </InfoDialog>
      )}
    </div>
  );
}
