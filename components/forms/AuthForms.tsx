import { useEffect, useState } from "react";
import {
  FieldValues,
  FormProvider,
  Path,
  SubmitHandler,
  useForm,
} from "react-hook-form";
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "../ui/form";
import { Input } from "../ui/input";
import Link from "next/link";
import { Button } from "../ui/button";
import { z, ZodType } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { useRouter } from "next/navigation";
import { ROUTES } from "@/constant/route";

interface AuthFormProps<T extends FieldValues> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  schema: ZodType<T> | any;
  defaultValues: T;
  formType: "SIGN_IN" | "SIGN_UP";
  onSubmit: (data: T) => Promise<ActionResponse | void>;
}

const AuthForms = <T extends FieldValues>({
  schema,
  defaultValues,
  formType,
  onSubmit,
}: AuthFormProps<T>) => {
  // define your form
  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues,
  });
  const router = useRouter();
  const [submitError, setSubmitError] = useState("");
  const [destination, setDestination] = useState("/");
  useEffect(() => {
    const next = new URLSearchParams(window.location.search).get("next");
    if (next && /^\/(invitations|org)\//.test(next) && !next.includes("\\"))
      setDestination(next);
  }, []);

  const handleSubmit: SubmitHandler<T> = async (data) => {
    setSubmitError("");
    try {
      const results = (await onSubmit(data)) as ActionResponse;
      if (results?.success) {
        // Handle successful submission
        if (formType === "SIGN_UP")
          toast.success("Account created. Sign in to continue.");
        router.push(
          formType === "SIGN_UP"
            ? `/sign-in?next=${encodeURIComponent(destination)}`
            : destination,
        );
      } else {
        // Handle errors
        setSubmitError(
          results?.error?.message ||
            "Unable to sign in right now. Please try again.",
        );
      }
    } catch {
      setSubmitError("Unable to sign in right now. Please try again shortly.");
    }
  };

  const buttonText = formType === "SIGN_IN" ? "Sign In" : "Sign Up";
  return (
    <FormProvider {...form}>
      <form
        onSubmit={form.handleSubmit(handleSubmit)}
        onChange={() => {
          if (submitError) setSubmitError("");
        }}
        className="mt-10 space-y-6"
      >
        {Object.keys(defaultValues).map((field) => (
          <FormField
            key={field}
            control={form.control}
            name={field as Path<T>}
            render={({ field }) => (
              <FormItem className="flex w-full flex-col gap-2.5">
                <FormLabel className="paragraph-medium text-dark400_light700">
                  {field.name === "email"
                    ? "Email Address"
                    : field.name.charAt(0).toUpperCase() + field.name.slice(1)}
                </FormLabel>
                <FormControl>
                  <Input
                    required
                    type={field.name === "password" ? "password" : "text"}
                    {...field}
                    className="paragraph-regular background-light900_dark300 light-border-2 text-dark300_light700 no-focus min-h-12 rounded-1.5 border"
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        ))}

        {formType === "SIGN_IN" && (
          <div className="text-right">
            <Link href="/forgot-password" className="text-sm underline">
              Forgot password?
            </Link>
          </div>
        )}
        {submitError && (
          <p role="alert" className="text-sm text-destructive">
            {submitError}
          </p>
        )}
        <Button
          disabled={form.formState.isSubmitting}
          className="primary-gradient paragraph-medium min-h-12 w-full rounded-2 px-4 py-3 font-inter !text-light-900"
        >
          {form.formState.isSubmitting
            ? buttonText === "Sign In"
              ? "Signing in…"
              : "Signing Up..."
            : buttonText}
        </Button>

        {formType === "SIGN_IN" ? (
          <p>
            Don&apos;t have an account?{" "}
            <Link
              href={`${ROUTES.SIGN_UP}?next=${encodeURIComponent(destination)}`}
              className="paragraph-semibold primary-text-gradient"
            >
              Sign up
            </Link>
          </p>
        ) : (
          <p>
            Already have an account?{" "}
            <Link
              href={`${ROUTES.SIGN_IN}?next=${encodeURIComponent(destination)}`}
              className="paragraph-semibold primary-text-gradient"
            >
              Sign in
            </Link>
          </p>
        )}
      </form>
    </FormProvider>
  );
};

export default AuthForms;
