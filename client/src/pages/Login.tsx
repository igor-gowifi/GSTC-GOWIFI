import { useState } from 'react';
import { signIn } from '@/services/auth';
import { AuthLayout } from '@/components/AuthLayout';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';

const rememberedEmailKey = 'gowifi-dev-remembered-email';

function getRememberedEmail() {
  try {
    return localStorage.getItem(rememberedEmailKey) ?? '';
  } catch {
    return '';
  }
}

async function rememberLogin(email: string, password: string) {
  try {
    localStorage.setItem(rememberedEmailKey, email);
  } catch {
    // Storage may be disabled by the browser.
  }

  const { PasswordCredential } = window as Window & {
    PasswordCredential?: new (data: { id: string; password: string }) => Credential;
  };
  if (window.isSecureContext && PasswordCredential && navigator.credentials) {
    try {
      await navigator.credentials.store(new PasswordCredential({ id: email, password }));
    } catch {
      // Declining the browser's save prompt must not prevent sign-in.
    }
  }
}

export default function Login() {
  const [rememberedEmail] = useState(getRememberedEmail);
  const [remember, setRemember] = useState(Boolean(rememberedEmail));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mustChange, setMustChange] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');

  const handleLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const email = String(fields.get('email') ?? '').trim();
    const password = String(fields.get('password') ?? '');
    setError(null);
    setLoading(true);

    try {
      if (mustChange && newPassword !== confirm) {
        setError('As senhas não coincidem.');
        return;
      }
      const result = await signIn(email, password, mustChange ? newPassword : undefined);
      if (result.mustChange) {
        setMustChange(true);
        return;
      }
      if (remember) await rememberLogin(email, mustChange ? newPassword : password);
      window.location.replace('/');
    } catch (err: any) {
      setError(err.message || 'Erro ao fazer login');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout title="Bem-vindo de volta" mobileTitle="Gestão de campo">
      <p className="mt-1.5 text-sm text-muted-foreground">
        Entre com seu e-mail e senha da GoWiFi.
      </p>
      <form onSubmit={handleLogin} className="mt-6 space-y-4 md:mt-8 md:space-y-5">
        <div className="space-y-1.5">
          <label htmlFor="email" className="text-sm font-medium">
            E-mail
          </label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            className="h-11 rounded-lg border-slate-300 px-3.5 shadow-none focus-visible:border-teal-600 focus-visible:ring-teal-600/20"
            placeholder="seu@email.com"
            defaultValue={rememberedEmail}
            readOnly={mustChange}
            required
            disabled={loading}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="password" className="text-sm font-medium">
            Senha
          </label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            className="h-11 rounded-lg border-slate-300 px-3.5 shadow-none focus-visible:border-teal-600 focus-visible:ring-teal-600/20"
            placeholder="Sua senha"
            readOnly={mustChange}
            required
            disabled={loading}
          />
        </div>
        {error && <div role="alert" className="text-sm text-red-600 dark:text-red-300">{error}</div>}
        {mustChange && (
          <>
            <p className="text-sm">Defina uma nova senha para acessar o DEV.</p>
            <label htmlFor="newPassword">Nova senha</label>
            <Input id="newPassword" name="newPassword" type="password" autoComplete="new-password" required minLength={8}
              value={newPassword} onChange={event => setNewPassword(event.target.value)} />
            <label htmlFor="confirm">Confirmar nova senha</label>
            <Input id="confirm" name="confirm" type="password" autoComplete="new-password" required minLength={8}
              value={confirm} onChange={event => setConfirm(event.target.value)} />
          </>
        )}
        <div className="flex items-start gap-2">
          <Checkbox
            id="remember"
            checked={remember}
            disabled={loading}
            onCheckedChange={checked => {
              setRemember(checked === true);
              if (checked !== true) {
                try {
                  localStorage.removeItem(rememberedEmailKey);
                } catch {
                  // Storage may be disabled by the browser.
                }
              }
            }}
            className="mt-0.5 border-slate-400 data-[state=checked]:bg-[#343d50] data-[state=checked]:text-white"
          />
          <div className="space-y-1">
            <label htmlFor="remember" className="cursor-pointer text-sm font-medium">Lembrar de mim</label>
            {remember && (
              <p className="text-xs text-muted-foreground">
                O DEV lembra seu e-mail. Para preencher a senha, salve-a no navegador.
              </p>
            )}
          </div>
        </div>
        <Button type="submit" className="h-12 w-full rounded-lg bg-[#343d50] text-base font-semibold text-white hover:bg-[#222b3d] focus-visible:ring-teal-600/40" disabled={loading}>
          {loading ? 'Entrando...' : mustChange ? 'Alterar senha e entrar' : 'Entrar'}
        </Button>
        <a href="/forgot-password" className="block text-center text-sm underline underline-offset-4 hover:text-teal-700 dark:hover:text-teal-300">
          Esqueci minha senha
        </a>
      </form>
    </AuthLayout>
  );
}
