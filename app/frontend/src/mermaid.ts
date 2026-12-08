type Mermaid = {
  initialize: (config: Record<string, unknown>) => void;
  render: (id: string, source: string) => Promise<{ svg: string }>;
};
type SafeMermaid = Mermaid & {
  renderSafe: (
    id: string,
    source: string,
    config: Record<string, unknown>,
  ) => Promise<{ svg: string }>;
};
let pending: Promise<Mermaid> | undefined;
let queue: Promise<unknown> = Promise.resolve();
export async function loadMermaid(): Promise<SafeMermaid> {
  if (!pending)
    pending = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/vendor/mermaid.min.js";
      script.onload = () =>
        resolve((window as unknown as { mermaid: Mermaid }).mermaid);
      script.onerror = () => {
        pending = undefined;
        reject(new Error("本地 Mermaid 资源加载失败"));
      };
      document.head.appendChild(script);
    });
  const mermaid = await pending;
  return Object.assign(mermaid, {
    renderSafe: (
      id: string,
      source: string,
      config: Record<string, unknown>,
    ) => {
      const task = queue.then(async () => {
        mermaid.initialize(config);
        return mermaid.render(id, source);
      });
      queue = task.catch(() => {});
      return task;
    },
  });
}
