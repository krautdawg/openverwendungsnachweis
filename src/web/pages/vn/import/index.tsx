import { useNavigate, useParams } from 'react-router';
import type { Me } from '../../../../shared/auth.ts';
import { ApiError } from '../../../lib/api.ts';
import type { ImportPreview } from '../../../../shared/vn/imports.ts';
import { Preview } from './Preview.tsx';
import { Start } from './Start.tsx';
import './import.css';

/** /einlesen/:id?: choose a file, then its preview, commit and undo. */
export function Imports({ me }: { me: Me }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const mayWrite = me.permissions.grants === 'write';
  const opened = (run: ImportPreview) => {
    void navigate(`/einlesen/${run.id}`);
    window.scrollTo(0, 0);
  };
  return id ? <Preview key={id} id={id} mayWrite={mayWrite} /> : <Start me={me} mayWrite={mayWrite} opened={opened} />;
}

/** What the server refused, with the field it names. */
export const Refusal = ({ error }: { error: Error | undefined }) => error && (
  <div className="alert alert-error" role="alert">
    {error instanceof ApiError ? <><b>{error.problem.title}</b> {error.problem.errors?.map((e) => e.message).join(' ') || error.problem.detail}</> : error.message}
  </div>
);
