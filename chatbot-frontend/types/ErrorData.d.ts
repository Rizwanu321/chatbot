type ErrorDetailItem = {
  msg?: string;
};

type ErrorData = {
  message?: string;
  detail?: string | ErrorDetailItem[];
};
