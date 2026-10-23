import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

/** Retired implicit callback: never consume, store, or log URL credentials. */
export default function AuthCallback() {
  const navigate = useNavigate();
  useEffect(() => {
    window.history.replaceState(null, '', window.location.pathname);
    navigate('/signin', { replace: true, state: { authError:
      'This legacy login callback is no longer supported. Sign in through DIFARYX.' } });
  }, [navigate]);
  return <p>Returning to sign in...</p>;
}
