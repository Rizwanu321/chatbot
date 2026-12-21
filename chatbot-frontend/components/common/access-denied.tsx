export function AccessDenied() {
  return (
    <section className="flex h-full min-h-[calc(100vh-8rem)] w-full flex-col items-center justify-center gap-2 p-5">
      <h1 className="text-center text-xl font-medium text-foreground">
        You do not have access to this page.
        <br /> Please contact your administrator for assistance.
      </h1>
    </section>
  );
}
