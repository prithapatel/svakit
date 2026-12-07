// Lorem ipsum placeholder text, reproducible from a seed.
import { seededRandom } from "../dev/data.ts";

const opening = "Lorem ipsum dolor sit amet, consectetur adipiscing elit";
const vocabulary = ("a ac accumsan adipiscing aenean aliquam aliquet amet ante arcu at auctor augue bibendum blandit commodo condimentum congue consectetur consequat convallis cras cursus dapibus diam dictum dignissim dolor donec dui duis egestas eget eleifend elementum elit enim erat eros est et etiam eu euismod facilisis fames faucibus felis fermentum feugiat fringilla fusce gravida habitant hendrerit iaculis id imperdiet in integer interdum ipsum justo lacinia lacus laoreet lectus leo libero ligula lobortis lorem luctus maecenas magna malesuada massa mattis mauris metus mi molestie mollis morbi nam nec neque nibh nisi nisl non nulla nullam nunc odio orci ornare pellentesque pharetra phasellus placerat porta porttitor posuere praesent pretium proin pulvinar purus quam quis rhoncus risus rutrum sagittis sapien scelerisque sed sem semper senectus sit sodales sollicitudin suscipit suspendisse tellus tempor tempus tincidunt tortor tristique turpis ullamcorper ultrices ultricies urna ut varius vehicula vel velit venenatis vestibulum vitae vivamus viverra volutpat vulputate").split(" ");

export type LoremUnit = "paragraphs" | "sentences" | "words" | "list";
export type LoremOptions = { unit: LoremUnit; count: number; startWithLorem: boolean; format: "plain" | "html" | "markdown"; seed: number };

export function lorem(options: LoremOptions) {
  const random = seededRandom(options.seed);
  const pick = () => vocabulary[Math.floor(random() * vocabulary.length)];
  const between = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));
  let first = options.startWithLorem;
  const sentence = () => {
    const length = between(6, 16);
    const words = Array.from({ length }, pick);
    if (first) { first = false; return opening + ", " + words.slice(0, Math.max(2, length - 8)).join(" ") + "."; }
    // An occasional comma reads more naturally.
    if (length > 9) words[between(3, length - 4)] += ",";
    const text = words.join(" ");
    return text[0].toUpperCase() + text.slice(1) + ".";
  };
  const paragraph = () => Array.from({ length: between(4, 7) }, sentence).join(" ");
  const count = Math.max(1, Math.min(options.unit === "words" ? 10_000 : 500, Math.round(options.count)));

  if (options.unit === "words") {
    const words = options.startWithLorem ? opening.replace(",", "").toLowerCase().split(" ") : [];
    while (words.length < count) words.push(pick());
    const text = words.slice(0, count).join(" ");
    const out = text[0].toUpperCase() + text.slice(1);
    return options.format === "html" ? `<p>${out}</p>` : out;
  }
  if (options.unit === "sentences") {
    const out = Array.from({ length: count }, sentence).join(" ");
    return options.format === "html" ? `<p>${out}</p>` : out;
  }
  if (options.unit === "list") {
    const items = Array.from({ length: count }, () => sentence().replace(/\.$/, ""));
    if (options.format === "html") return "<ul>\n" + items.map((item) => `  <li>${item}</li>`).join("\n") + "\n</ul>";
    return items.map((item) => (options.format === "markdown" ? "- " : "• ") + item).join("\n");
  }
  const paragraphs = Array.from({ length: count }, paragraph);
  return options.format === "html" ? paragraphs.map((p) => `<p>${p}</p>`).join("\n\n") : paragraphs.join("\n\n");
}
