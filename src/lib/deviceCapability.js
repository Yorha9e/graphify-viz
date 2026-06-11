/**
 * Detect device capability tier for adaptive rendering.
 * Returns: 'low' | 'medium' | 'high'
 */
export function detectCapability(nodeCount) {
  const nav = navigator;
  const mem = nav.deviceMemory || 4; // navigator.deviceMemory is in GB
  const cores = nav.hardwareConcurrency || 2;
  const connection = nav.connection || nav.mozConnection || nav.webkitConnection;
  const slowConnection = connection && (
    connection.saveData === true ||
    ['slow-2g', '2g', '3g'].includes(connection.effectiveType)
  );
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // Score: higher = better
  let score = 0;
  if (cores >= 8) score += 2;
  else if (cores >= 4) score += 1;
  if (mem >= 8) score += 2;
  else if (mem >= 4) score += 1;
  if (!slowConnection) score += 1;
  if (!reducedMotion) score += 1;
  if (nodeCount < 500) score += 2;
  else if (nodeCount < 2000) score += 1;
  // else: nodeCount >= 2000 adds no score

  if (score >= 6) return 'high';
  if (score >= 3) return 'medium';
  return 'low';
}

export function getSettingsForTier(tier, nodeCount) {
  // Default = 'medium'
  const settings = {
    enableGSAP: true,
    enableHyperedges: true,
    physicsIterations: 200,
    stabilization: 'full',
    nodeLimit: 5000,
    aggregationThreshold: 5000,
    fontBaseSize: 12,
    edgeWidth: { extracted: 2, inferred: 1 },
    searchDebounce: 100,
    hoverDebounce: 80,
    enableShadows: true,
    improveLayout: true,
    hierarchyMode: 'progressive',
    expandOnClick: false,
  };

  if (tier === 'high') {
    return settings;
  }

  if (tier === 'medium') {
    return {
      ...settings,
      physicsIterations: 150,
      searchDebounce: 120,
      hoverDebounce: 100,
    };
  }

  // Low tier - aggressive cuts
  return {
    ...settings,
    enableGSAP: false,
    enableHyperedges: false,
    physicsIterations: 80,
    stabilization: 'fast',
    nodeLimit: 1500,
    aggregationThreshold: 1500,
    fontBaseSize: 11,
    edgeWidth: { extracted: 1.5, inferred: 1 },
    searchDebounce: 250,
    hoverDebounce: 200,
    enableShadows: false,
    improveLayout: false,
    hierarchyMode: 'hub-only',
    expandOnClick: true,
  };
}

export function shouldAggregate(nodeCount, settings) {
  return nodeCount > settings.aggregationThreshold;
}
