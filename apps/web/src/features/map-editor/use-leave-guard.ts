import { useEffect, useRef, useState, type RefObject } from 'react';

/** O que o clique faria: seguir um link, ou "Sair" (da conta), que é um botão do HUD. */
function exitOf(event: MouseEvent): HTMLElement | null {
  if (event.defaultPrevented || event.button !== 0) return null;
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return null; // outra aba
  const element = (event.target as Element | null)?.closest?.<HTMLElement>(
    'a[href], header button',
  );
  if (!element) return null;
  if (element instanceof HTMLAnchorElement) return element.target === '_blank' ? null : element;
  return element.textContent?.trim() === 'Sair' ? element : null;
}

/**
 * Com mudanças por salvar (`active`), toda saída da página pede confirmação: fechar a aba e
 * recarregar (o navegador pergunta), os links da página, "Sair" e o "voltar" do navegador.
 * `scope`: os cliques dentro dele são do próprio editor.
 */
export function useLeaveGuard(active: boolean, scope: RefObject<HTMLElement | null>) {
  const [leave, setLeave] = useState<(() => void) | null>(null);
  const confirmed = useRef(false);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    const ask = (go: () => void) => setLeave(() => go);

    window.addEventListener(
      'beforeunload',
      (event) => {
        if (!confirmed.current) event.preventDefault();
      },
      { signal },
    );
    // Na captura, antes de o Next seguir o link.
    document.addEventListener(
      'click',
      (event) => {
        if (confirmed.current || scope.current?.contains(event.target as Node)) return;
        const exit = exitOf(event);
        if (!exit) return;
        event.preventDefault();
        event.stopPropagation();
        ask(() => exit.click());
      },
      { signal, capture: true },
    );
    // Sem a Navigation API (navegador antigo), o "voltar" sai sem perguntar.
    const navigation = 'navigation' in window ? window.navigation : null;
    navigation?.addEventListener(
      'navigate',
      (event) => {
        if (confirmed.current || event.navigationType !== 'traverse' || !event.cancelable) return;
        event.preventDefault();
        const { key } = event.destination;
        ask(() => void navigation.traverseTo(key));
      },
      { signal },
    );
    return () => controller.abort();
  }, [active, scope]);

  // Terminou de salvar com a pergunta na tela: não há mais o que perder, e a pessoa quer sair.
  useEffect(() => {
    if (active || !leave) return;
    queueMicrotask(() => {
      setLeave(null);
      leave();
    });
  }, [active, leave]);

  return {
    /** Há uma saída esperando a resposta da pessoa. */
    asking: active && leave !== null,
    /** Faz `go` agora ou, com mudanças por salvar, depois de confirmar. */
    request(go: () => void) {
      if (active) setLeave(() => go);
      else go();
    },
    confirm() {
      confirmed.current = true;
      setLeave(null);
      leave?.();
    },
    stay() {
      setLeave(null);
    },
  };
}
