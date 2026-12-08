import { createConfig } from "../src/core/config.js";
import { CatalogService } from "../src/core/catalog-service.js";

const catalog = new CatalogService(createConfig());
for (const query of process.argv.slice(2)) {
  const best = await catalog.best(query);
  const all = await catalog.search(query, { limit: 6 });
  console.log(
    `${query}  ->  ${best ? `${best.name} (${best.year}) ${best.type} ${best.imdbId}` : "NONE"}`,
  );
  console.log(
    `   candidates: ${all
      .slice(0, 5)
      .map((title) => `${title.type}:${title.name}(${title.year})`)
      .join(" | ")}`,
  );
}
