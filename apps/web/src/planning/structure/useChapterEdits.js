// The writes of the Structure view: a chapter's picture and a new dependency (an "enables" link of the planner). Each says in plain words why it failed.
import { useState } from 'react';
import { useWrites } from '../../shell/writes.jsx';
import { explainFailure, send } from '../../structure/helpers.js';
import { createLinkRequest, explainLinkFailure } from '../../planner/requests.js';
import { chapterImageRequest, uploadChapterImage } from './requests.js';

const isOk = (status) => status === 200 || status === 201;

/**
 * @param {{ bookId: string, refresh: () => void }} p
 * @returns {{ busy: boolean, error: string | null, setImage: (chapter: number, file: File) => Promise<boolean>, removeImage: (chapter: number) => Promise<boolean>, addDependency: (v: { scene: string, requires: string }) => Promise<boolean> }}
 */
export function useChapterEdits({ bookId, refresh }) {
  const { track } = useWrites();
  const [state, setState] = useState({ busy: false, error: null });
  const fail = (error) => {
    setState({ busy: false, error });
    return false;
  };
  const done = () => {
    setState({ busy: false, error: null });
    refresh();
    return true;
  };

  async function setImage(chapter, file) {
    setState({ busy: true, error: null });
    const up = await track(bookId, async () => {
      const r = await uploadChapterImage(bookId, file);
      return { ...r, status: r.ok ? 201 : 0 };
    });
    if (!up.ok) return fail(up.message);
    const req = chapterImageRequest(bookId, chapter, up.path);
    const { status, json } = await track(bookId, () => send(req.url, req.body));
    return isOk(status) ? done() : fail(explainFailure(status, json));
  }

  async function removeImage(chapter) {
    setState({ busy: true, error: null });
    const req = chapterImageRequest(bookId, chapter, null);
    const { status, json } = await track(bookId, () => send(req.url, req.body));
    return isOk(status) ? done() : fail(explainFailure(status, json));
  }

  async function addDependency({ scene, requires }) {
    setState({ busy: true, error: null });
    const req = createLinkRequest(bookId, { from: requires, to: scene, relation: 'enables' });
    const { status, json } = await track(bookId, () => send(req.url, req.body));
    return isOk(status) ? done() : fail(explainLinkFailure(status, json) ?? explainFailure(status, json));
  }

  return { busy: state.busy, error: state.error, setImage, removeImage, addDependency };
}
