import { smile } from "../utils/images";

const ProgressBar = ({ currentTime, duration }) => {
  const percentage = duration > 0 ? (currentTime / duration) * 100 : 0;

  return (
    <div className="w-full flex flex-col gap-1.5 py-6 px-6 relative">
      <div className="relative w-full h-1.5">
        <div className="absolute top-0 left-0 w-full h-full bg-gray-200 rounded-full" />

        <div
          className="absolute top-0 left-0 h-full bg-linear-to-r from-primary-300 to-primary-200 rounded-full transition-all duration-300 ease-linear"
          style={{ width: `${percentage}%` }}
        />

        <div
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 transition-all duration-300 ease-linear"
          style={{ left: `${percentage}%` }}
        >
          <div className="w-7 h-7 bg-white rounded-full shadow-lg border border-gray-50 flex items-center justify-center">
            <img src={smile} alt="smile" className="w-6 h-6 object-contain" />
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProgressBar;
