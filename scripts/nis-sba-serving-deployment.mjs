// Wrangler returns deployment history. A redeployment of an older version
// can be current, so compare deployment times, never version creation times.
export function assertServingDeployment(history, expectedVersion) {
  const deployments = Array.isArray(history) ? history : history?.deployments;
  if (!Array.isArray(deployments) || !deployments.length || !expectedVersion)
    throw Error("Serving Worker deployment inventory unavailable");

  const times = deployments.map(item => Date.parse(item?.created_on));
  if (times.some(time => !Number.isFinite(time)))
    throw Error("Serving Worker deployment timestamp unavailable");
  const newest = Math.max(...times);
  const current = deployments.filter((_, index) => times[index] === newest);
  const versions = current[0]?.versions;
  if (current.length !== 1 || versions?.length !== 1 ||
      versions[0].version_id !== expectedVersion || Number(versions[0].percentage) !== 100)
    throw Error("The actual 100% serving Worker changed or is ambiguous; owner release requires new review");
}
