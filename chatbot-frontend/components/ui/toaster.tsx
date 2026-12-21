"use client";

import { Toaster as SonnerToaster, type ToasterProps } from "sonner";

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <SonnerToaster richColors position="top-right" closeButton {...props} />
  );
};

export { Toaster };
