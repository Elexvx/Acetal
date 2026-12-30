/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: "no-circular-runtime",
      severity: "error",
      comment: "Prevent runtime circular dependencies across modules ([CA-ADP]).",
      from: {},
      to: {
        circular: true,
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      name: "no-cross-feature-imports",
      severity: "error",
      comment: "Feature slices must stay isolated from sibling feature slices ([DR-05]).",
      from: {
        path: "^src/features/([^/]+)/",
      },
      to: {
        path: "^src/features/([^/]+)/",
        pathNot: "^src/features/$1/",
      },
    },
    {
      name: "no-platform-to-features-except-manifest-catalog",
      severity: "warn",
      comment: "Keep platform layer independent from feature implementations ([DR-04]). Only the static manifest catalog currently aggregates feature manifests.",
      from: {
        path: "^src/platform/",
        pathNot: "^src/platform/modules/catalog\\.ts$",
      },
      to: {
        path: "^src/features/",
      },
    },
  ],
  options: {
    doNotFollow: {
      path: "node_modules",
    },
    tsPreCompilationDeps: false,
    exclude: {
      path: "(node_modules|\\.umi|dist|\\.test\\.ts$)",
    },
  },
};
