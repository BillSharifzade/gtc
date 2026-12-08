'use client';
// Shown when a page cannot be built, for example while the API is restarting.
import { useEffect } from 'react';

export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  const en = typeof window !== 'undefined' && /^\/en(\/|$)/.test(window.location.pathname);
  return (
    <section className="phead">
      <div className="wrap nf">
        <h1>{en ? 'Something went wrong' : 'Что-то пошло не так'}</h1>
        <p>{en ? 'The page could not be loaded. Please try again in a moment.' : 'Не удалось загрузить страницу. Попробуйте ещё раз через минуту.'}</p>
        <div className="hero__acts"><button type="button" className="btn btn-primary btn-lg" onClick={() => reset()}>{en ? 'Try again' : 'Попробовать ещё раз'}</button></div>
      </div>
    </section>
  );
}
