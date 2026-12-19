// Right after an edge function starts, the database can reject its service
// key as "JWT issued at future" (PGRST303): the function's clock runs a little
// ahead of the database's. A second later the same request succeeds, so wait
// and retry only that rejection.
export function retryOnClockSkew(baseFetch: typeof fetch = fetch, waitMs = 1000, attempts = 4): typeof fetch {
  return async (input, init) => {
    for (let attempt = 1; ; attempt += 1) {
      const response = await baseFetch(input, init);
      if (attempt >= attempts || response.status !== 401) return response;
      if (!(await response.clone().text()).includes("PGRST303")) return response;
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
  };
}
