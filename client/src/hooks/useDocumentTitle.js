import { useEffect } from 'react';

export function useDocumentTitle(title) {
  useEffect(() => {
    document.title = title
      ? `${title} | University Technology Festival`
      : 'University Technology Festival';
  }, [title]);
}
