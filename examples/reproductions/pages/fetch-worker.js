onmessage = async () => {
  const response = await fetch("message.txt?from=worker");
  postMessage((await response.text()).trim());
};
