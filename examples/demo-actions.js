// Ações da demonstração para gerar eventos que o diagnóstico do Reportar Kit registra.
const widget = document.querySelector('reportar-widget');
// Exemplo do gancho getContext: a plataforma anexa dados próprios ao diagnóstico.
widget.getContext = () => ({ plano: 'Pro', empresa: 'Loja Demonstração', recursoNovoCheckout: true });

document.querySelector('[data-demo-failure]')?.addEventListener('click', async () => {
  console.warn('Estoque desatualizado para o pedido 1042');
  await fetch('/demo/falha?cliente=ana@example.test').catch(() => {});
  setTimeout(() => { throw new TypeError('Cannot read properties of undefined (reading "total")'); });
});
