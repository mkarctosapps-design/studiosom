import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechCtor = new () => SpeechRecognitionLike;

export function useVoiceRecognition(onFinalTranscript: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [supported, setSupported] = useState(false);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const callbackRef = useRef(onFinalTranscript);
  callbackRef.current = onFinalTranscript;

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: SpeechCtor;
      webkitSpeechRecognition?: SpeechCtor;
    };
    setSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const stopListening = useCallback(() => {
    recognitionRef.current?.stop();
    setListening(false);
  }, []);

  const startListening = useCallback(() => {
    setVoiceError(null);
    const win = window as unknown as {
      SpeechRecognition?: SpeechCtor;
      webkitSpeechRecognition?: SpeechCtor;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setVoiceError('Reconhecimento de voz não suportado neste navegador. Digite seu pedido na barra.');
      return;
    }

    if (listening) {
      stopListening();
      return;
    }

    try {
      const recognition = new Ctor();
      recognition.lang = 'pt-BR';
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setListening(true);
        setTranscript('');
      };

      recognition.onresult = (event) => {
        let combined = '';
        let isFinal = false;
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          combined += result[0]?.transcript || '';
          if (result.isFinal) isFinal = true;
        }
        const cleaned = combined.trim();
        setTranscript(cleaned);
        if (isFinal && cleaned) {
          setListening(false);
          callbackRef.current(cleaned);
        }
      };

      recognition.onerror = (event) => {
        setListening(false);
        if (event.error === 'not-allowed') {
          setVoiceError('Permita o uso do microfone no navegador para falar seus pedidos.');
        } else if (event.error === 'no-speech') {
          setVoiceError('Nenhuma voz detectada. Tente falar novamente perto do microfone.');
        } else if (event.error !== 'aborted') {
          setVoiceError('Não foi possível capturar o áudio. Tente novamente ou digite.');
        }
      };

      recognition.onend = () => {
        setListening(false);
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setListening(false);
      setVoiceError('Erro ao iniciar o microfone.');
    }
  }, [listening, stopListening]);

  return {
    supported,
    listening,
    transcript,
    voiceError,
    startListening,
    stopListening,
  };
}
