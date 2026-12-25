import { type Option, Select } from "@/components/ui/select";
import { accountLabel } from "@/lib/names";
import { type Chosen, readChosen, usualWriter, writerName } from "@/overview/writer";
import { useData } from "@/state/data";
import { setSettings, useSetting } from "@/state/settings";
import { providerNames, text } from "@/text";

/** The select cannot hold an empty value. No id of an account or a model has a line break in it. */
const USUAL = "\n";
const asValue = ({ account, model = "" }: Chosen) => `${account}\n${model}`;

/** Without a subscription that is signed in there is nobody to choose. */
export const useHasWriter = () => useData((data) => usualWriter(data.accounts) !== undefined);

/** Any model of any subscription that is signed in. The lightest one is asked unless the person wants another. */
export function WriterChoice() {
  const accounts = useData((data) => data.accounts);
  const value = useSetting("digest", (value) => value);
  const chosen = readChosen(value);
  const usual = usualWriter(accounts);
  if (!usual) return null;
  const words = text.overview;
  const options: Option[] = accounts
    .filter(({ status }) => status === "ready")
    .flatMap(({ id, provider, name, models }) =>
      models.map((model) => ({
        value: asValue({ account: id, model: model.id }),
        label: `${providerNames[provider]} ${model.name}`,
        hint: accountLabel({ provider, accountName: name }),
      })),
    );
  const current = chosen && asValue(chosen);
  return (
    <Select
      label={words.writer}
      value={options.some((option) => option.value === current) ? current : USUAL}
      options={[{ value: USUAL, label: words.writerUsual, hint: writerName(usual) }, ...options]}
      onChange={(next) => {
        const [account, model] = next.split("\n");
        void setSettings({ digest: next === USUAL ? null : { account, model } });
      }}
    />
  );
}
