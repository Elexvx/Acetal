import { StandaloneStatusRoute } from "./exception/standalone-status";

export default function NotFoundRoute() {
  return <StandaloneStatusRoute status="404" />;
}
