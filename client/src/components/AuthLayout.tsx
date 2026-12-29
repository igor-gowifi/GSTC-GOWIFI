import type { ReactNode } from 'react';

type AuthLayoutProps = {
  title: string;
  mobileTitle?: string;
  children: ReactNode;
};

export function AuthLayout({ title, mobileTitle, children }: AuthLayoutProps) {
  return (
    <main className="grid min-h-dvh grid-rows-[auto_1fr] bg-background text-foreground md:grid-cols-2 md:grid-rows-1">
      <section className="relative isolate flex flex-col justify-between overflow-hidden bg-linear-to-br from-[#373f51] to-[#202635] px-6 py-5 text-white md:gap-16 md:px-[4vw] md:py-12">
        <div aria-hidden="true" className="pointer-events-none absolute right-0 bottom-0 -z-10 aspect-square w-[90%] translate-x-1/2 translate-y-1/2 rounded-full border-[clamp(1.25rem,3vw,3.5rem)] border-[#9bcebf]/15">
          <div className="absolute inset-[14%] rounded-full border-[clamp(1.25rem,3vw,3.5rem)] border-[#9bcebf]/25" />
        </div>
        <img
          src="/GOWifi_Final-02.png"
          alt="GoWiFi"
          className="mx-auto w-44 brightness-0 invert md:mx-0 md:-ml-[4%] md:w-[54%] md:max-w-96"
        />
        <div className="hidden max-w-lg md:block">
          <h2 className="text-3xl leading-tight font-semibold tracking-tight lg:text-4xl">
            Gestão de campo<br />
            <span className="text-[#a4d9ca]">em um só lugar.</span>
          </h2>
          <p className="mt-4 max-w-sm text-base leading-relaxed text-slate-200">
            Acompanhe as solicitações técnicas, organize os agendamentos e consulte o histórico de cada atendimento.
          </p>
        </div>
      </section>

      <section className="flex items-center justify-center px-6 py-5 md:p-10">
        <div className="w-full max-w-sm">
          <h1 className="text-2xl font-semibold tracking-tight text-[#343d50] dark:text-white sm:text-[1.7rem]">
            {mobileTitle && <span className="md:hidden">{mobileTitle}</span>}
            <span className={mobileTitle ? 'hidden md:inline' : undefined}>{title}</span>
          </h1>
          {children}
        </div>
      </section>
    </main>
  );
}
