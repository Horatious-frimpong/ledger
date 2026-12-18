import { useEffect } from "react";
import { APP_NAME } from "../../shared/constants";

export function usePageTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME;
  }, [title]);
}
