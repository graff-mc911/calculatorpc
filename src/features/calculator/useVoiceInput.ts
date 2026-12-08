import { useCallback, useEffect, useRef, useState } from 'react';

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
};

function getCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as Record<string, unknown>;
  return (w.SpeechRecognition || w.webkitSpeechRecognition || null) as (new () => SpeechRecognitionLike) | null;
}

/** Browser speech-to-text (Web Speech API). `supported` is false on browsers without it (e.g. Firefox). */
export function useVoiceInput(lang: string, onText: (t: string) => void) {
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');
  const rec = useRef<SpeechRecognitionLike | null>(null);
  const supported = typeof window !== 'undefined' && !!getCtor();

  useEffect(() => () => rec.current?.stop(), []);

  const toggle = useCallback(() => {
    if (listening) {
      rec.current?.stop();
      return;
    }
    const Ctor = getCtor();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = lang;
    r.interimResults = false;
    r.continuous = false;
    r.onresult = (e) => {
      const text = Array.from(e.results).map((x) => x[0]?.transcript || '').join(' ').trim();
      if (text) onText(text);
    };
    r.onerror = (e) => setError(e.error === 'not-allowed' ? 'Немає доступу до мікрофона' : 'Не вдалося розпізнати мову');
    r.onend = () => setListening(false);
    rec.current = r;
    setError('');
    setListening(true);
    r.start();
  }, [lang, listening, onText]);

  return { supported, listening, error, toggle };
}
